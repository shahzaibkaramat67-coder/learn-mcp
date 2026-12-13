
import { handleAuthRequest } from "./lib/auth-handler";
import { getMigrations } from "better-auth/db/migration";
import { routeTenantDatabase } from "./lib/tenant-database-router";
import { registerSalesTools } from "./lib/sales-tools";
import { registerSalesAppTools } from "./lib/sales-app-tools";
import { registerPolicyTools } from "./lib/policy-tools";
import { registerProductTools } from "./lib/product-tools";
import {
  createAuth,
  getMcpResource,
  getOAuthIssuer,
} from "./lib/auth";
import { requireMcpAuth } from "@better-auth/mcp";
import { registerCompanyTools } from "./lib/company-tools";
import { parseTenantRole } from "./lib/tenant-context";
import { reconcileTenantRegistry } from "./lib/tenant-provisioning";
import {
  McpServer,
  createMcpHandler,
} from "@modelcontextprotocol/server";
import { z } from "zod";

// Cloudflare bindings.
interface Env {
  NOTES: KVNamespace;
  STEP_09_AUTH_DB: D1Database;
  HYPERDRIVE: Hyperdrive;
  HYPERDRIVE_ENTERPRISE: Hyperdrive;

  HYPERDRIVE_PROVISIONER: Hyperdrive;
  ASSETS: Fetcher;
  BETTER_AUTH_SECRET: string;
  AUTH_MIGRATION_DIAGNOSTIC_SECRET: string;
  AUTH_MIGRATION_EXECUTION_SECRET: string;
  TENANT_RECONCILIATION_SECRET: string;
  BETTER_AUTH_URL: string;
  APPLICATION_URL: string;
  MCP_RESOURCE_URL?: string;
  AI?: Ai;
  STEP_09_TEST_EMBEDDER?: string;
  POLICY_SIMILARITY_THRESHOLD?: string;
}

const NoteSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type Note = z.infer<typeof NoteSchema>;

type AuthenticatedInfo = {
  token: string;
  clientId: string;
  scopes: string[];
  expiresAt?: number;
  resource?: URL;
  userId: string;
  orgId: string;
  role: "admin" | "member";
  tier: "shared" | "enterprise";
};

const ListNotesOutputSchema = z.object({
  notes: z.array(NoteSchema),
  count: z.number(),
  hasMore: z.boolean(),
});

const GetNoteOutputSchema = z.object({
  found: z.boolean(),
  note: NoteSchema.nullable(),
});

const CreateNoteOutputSchema = z.object({
  created: z.boolean(),
  note: NoteSchema,
});

const DeleteNoteOutputSchema = z.object({
  deleted: z.boolean(),
  id: z.string(),
});

function parseNote(value: string | null): Note | null {
  if (!value) return null;

  try {
    const parsed: unknown = JSON.parse(value);
    const result = NoteSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

// Every note belongs to one company and one user.
function notePrefix(orgId: string, userId: string): string {
  return `org:${orgId}:user:${userId}:note:`;
}

function noteKey(
  orgId: string,
  userId: string,
  noteId: string,
): string {
  return `${notePrefix(orgId, userId)}${noteId}`;
}

// Read only the authenticated user's notes.
async function readAllNotes(
  workerEnv: Env,
  identity: AuthenticatedInfo,
): Promise<Note[]> {
  const result = await workerEnv.NOTES.list({
    prefix: notePrefix(identity.orgId, identity.userId),
    limit: 1000,
  });

  const storedNotes = await Promise.all(
    result.keys.map(async (key) => {
      const value = await workerEnv.NOTES.get(key.name);
      return parseNote(value);
    }),
  );

  return storedNotes
    .filter((note): note is Note => note !== null)
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() -
        new Date(a.createdAt).getTime(),
    );
}

// Create an MCP server using the verified identity and tenant database.
function createServer(
  workerEnv: Env,
  identity: AuthenticatedInfo,
  salesDatabaseUrl: string,
  auth: ReturnType<typeof createAuth>,
) {
  const server = new McpServer({
    name: "learn-mcp-step-09",
    version: "1.0.0",
  });

  registerSalesTools(server, salesDatabaseUrl, identity);
  registerSalesAppTools(server, salesDatabaseUrl, identity, workerEnv.ASSETS, workerEnv.APPLICATION_URL);

  const embeddingEnv = {
    AI: workerEnv.AI,
    STEP_09_TEST_EMBEDDER: workerEnv.STEP_09_TEST_EMBEDDER,
    POLICY_SIMILARITY_THRESHOLD: workerEnv.POLICY_SIMILARITY_THRESHOLD,
  };

  registerPolicyTools(
    server,
    salesDatabaseUrl,
    identity,
    embeddingEnv,
  );

  registerProductTools(
    server,
    salesDatabaseUrl,
    identity,
    embeddingEnv,
  );

  registerCompanyTools(
    server,
    salesDatabaseUrl,
    workerEnv.APPLICATION_URL,
    workerEnv.NOTES,
    workerEnv.STEP_09_AUTH_DB,
    identity,
    auth,
  );

  return server;
}

export default {
  async fetch(
    request: Request,
    workerEnv: Env,
    _ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);

    // Internal tenant reconciliation endpoint.
    if (url.pathname === "/_internal/reconcile-tenants") {
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
      }

      if (
        request.headers.get("Authorization") !==
        `Bearer ${workerEnv.TENANT_RECONCILIATION_SECRET}`
      ) {
        return new Response("Unauthorized", { status: 401 });
      }

      try {
        const result = await reconcileTenantRegistry({
          authDatabase: workerEnv.STEP_09_AUTH_DB,
          sharedDatabaseUrl: workerEnv.HYPERDRIVE_PROVISIONER.connectionString,
        });

        return Response.json({
          success: true,
          ...result,
        });
      } catch (error) {
        console.error("Tenant reconciliation failed:", error);

        return Response.json(
          { success: false, error: "Tenant reconciliation failed" },
          { status: 500 },
        );
      }
    }

    // Protected, read-only Better Auth migration diagnostics.
    if (url.pathname === "/_internal/migration-diagnostics") {
      if (request.method !== "GET") {
        return new Response("Method not allowed", { status: 405 });
      }

      const diagnosticSecret =
        workerEnv.AUTH_MIGRATION_DIAGNOSTIC_SECRET;

      if (
        !diagnosticSecret ||
        request.headers.get("Authorization") !==
        `Bearer ${diagnosticSecret}`
      ) {
        return new Response("Unauthorized", { status: 401 });
      }

      try {
        const auth = createAuth(workerEnv);

        const plan = await getMigrations(auth.options, {
          throwOnUnsafe: false,
        });

        const migrationSql = await plan.compileMigrations();

        return Response.json({
          success: true,
          tablesToCreate: plan.toBeCreated,
          columnsToAdd: plan.toBeAdded,
          indexesToAdd: plan.toBeAddedIndexes,
          unsafeChanges: plan.unsafeChanges,
          schemaProblems: plan.schemaProblems,
          migrationSql,
          executionPerformed: false,
        });
      } catch (error) {
        console.error("Migration inspection failed:", error);

        return Response.json(
          {
            success: false,
            error: "Migration inspection failed",
            executionPerformed: false,
          },
          { status: 500 },
        );
      }
    }

    // Protected Better Auth schema initialization endpoint.
    if (url.pathname === "/_internal/run-auth-migrations") {
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
      }

      const migrationSecret =
        workerEnv.AUTH_MIGRATION_EXECUTION_SECRET;

      if (
        !migrationSecret ||
        request.headers.get("Authorization") !==
        `Bearer ${migrationSecret}`
      ) {
        return new Response("Unauthorized", { status: 401 });
      }

      try {
        const auth = createAuth(workerEnv);
        const plan = await getMigrations(auth.options, {
          throwOnUnsafe: false,
        });

        if (
          plan.unsafeChanges.length > 0 ||
          plan.schemaProblems.length > 0
        ) {
          return Response.json(
            {
              success: false,
              executionPerformed: false,
              unsafeChanges: plan.unsafeChanges,
              schemaProblems: plan.schemaProblems,
            },
            { status: 409 },
          );
        }

        await plan.runMigrations();

        return Response.json({
          success: true,
          executionPerformed: true,
          tablesCreated: plan.toBeCreated,
          columnsAdded: plan.toBeAdded,
          indexesAdded: plan.toBeAddedIndexes,
        });
      } catch (error) {
        console.error("Better Auth migration execution failed:", error);

        return Response.json(
          {
            success: false,
            executionPerformed: false,
            error: "Better Auth migration execution failed",
          },
          { status: 500 },
        );
      }
    }
    // Serve login, consent, organization selection, and browser client files.
    const assetRoutes: Record<string, string> = {
      "/login": "/login.html",
      "/login.html": "/login.html",
      "/consent": "/consent.html",
      "/consent.html": "/consent.html",
      "/select-organization": "/select-organization.html",
      "/select-organization.html": "/select-organization.html",
      "/accept-invitation": "/accept-invitation.html",
      "/auth-client.js": "/auth-client.js",
      "/sso-admin": "/sso-admin.html",
    };

    const assetPath = assetRoutes[url.pathname];

    if (assetPath) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405 });
      }

      const assetUrl = new URL(request.url);
      assetUrl.pathname = assetPath;

      return workerEnv.ASSETS.fetch(
        new Request(assetUrl, {
          method: request.method,
          headers: request.headers,
        }),
      );
    }

    // Better Auth API, OAuth, and discovery routes.
    if (
      url.pathname.startsWith("/api/auth/") ||
      url.pathname === "/api/auth" ||
      url.pathname.startsWith("/oauth2/") ||
      url.pathname.startsWith("/.well-known/")
    ) {
      return handleAuthRequest(request, workerEnv);
    }

    // Protected MCP endpoint.
    if (url.pathname === "/mcp") {
      const auth = createAuth(workerEnv);

      // Verify access tokens using Better Auth's in-process signing keys.
      const authenticate = requireMcpAuth(
        auth,
        async (authenticatedRequest, claims) => {
          const userId =
            typeof claims.sub === "string"
              ? claims.sub
              : null;

          const orgId =
            typeof claims.orgId === "string"
              ? claims.orgId
              : null;

          const clientId =
            typeof claims.azp === "string"
              ? claims.azp
              : null;

          const scopeClaim =
            typeof claims.scope === "string"
              ? claims.scope
              : "";

          const scopes = scopeClaim
            .split(" ")
            .filter(Boolean);

          const authorization =
            authenticatedRequest.headers.get("Authorization");

          const token = authorization?.startsWith("Bearer ")
            ? authorization.slice(7)
            : null;

          // Enforce required identity claims.
          if (!userId || !orgId || !clientId || !token) {
            return new Response("Invalid access token claims", {
              status: 403,
            });
          }

          // Verify current company membership on every request.
          const membership = await workerEnv.STEP_09_AUTH_DB
            .prepare(
              `SELECT role
               FROM member
               WHERE userId = ? AND organizationId = ?
               LIMIT 1`,
            )
            .bind(userId, orgId)
            .first<{ role: string }>();

          const tenantRole = membership
            ? parseTenantRole(membership.role)
            : null;

          if (!membership || !tenantRole) {
            return new Response("Company membership required", {
              status: 403,
            });
          }

          // Resolve, select, and provision the authenticated tenant database.
          let tenantRouting;

          try {
            tenantRouting = await routeTenantDatabase(
              workerEnv.HYPERDRIVE.connectionString,
              orgId,
              workerEnv,
            );
          } catch (error) {
            console.error(
              "Tenant database routing or provisioning failed:",
              error,
            );

            return new Response(
              "Tenant database routing or provisioning failed",
              { status: 500 },
            );
          }

          const salesDatabaseUrl = tenantRouting.databaseUrl;

          const authInfo: AuthenticatedInfo = {
            token,
            clientId,
            scopes,
            expiresAt:
              typeof claims.exp === "number"
                ? claims.exp
                : undefined,
            resource: new URL(getMcpResource(workerEnv)),
            userId,
            orgId,
            role: tenantRole,
            tier: tenantRouting.tier,
          };

          // Create the MCP handler only after authentication and tenant routing.
          const handler = createMcpHandler(
            (context) => {
              if (!context.authInfo) {
                throw new Error(
                  "Authenticated MCP context is required.",
                );
              }

              return createServer(
                workerEnv,
                context.authInfo as AuthenticatedInfo,
                salesDatabaseUrl,
                auth,
              );
            },
            {
              legacy: "reject",
            },
          );

          return handler.fetch(authenticatedRequest, {
            authInfo,
          });
        },
        {
          issuer: getOAuthIssuer(workerEnv),
          resource: getMcpResource(workerEnv),
          requiredScopes: ["mcp:tools"],
          challengeScopes: ["mcp:tools"],
        },
      );

      return authenticate(request);
    }

    return new Response("Route not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
