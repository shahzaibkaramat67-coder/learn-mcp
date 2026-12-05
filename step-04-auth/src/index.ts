
import { handleAuthRequest } from "./lib/auth-handler";
import { getMigrations } from "better-auth/db/migration";
import { createAuth, getMcpResource } from "./lib/auth";
import { requireMcpAuth } from "@better-auth/mcp";
import {
  McpServer,
  ResourceTemplate,
  createMcpHandler,
} from "@modelcontextprotocol/server";
import { z } from "zod";

// Cloudflare bindings.
interface Env {
  NOTES: KVNamespace;
  learn_mcp_step_04_auth: D1Database;
  ASSETS: Fetcher;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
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

// Create an MCP server using the verified identity and request bindings.
function createServer(
  workerEnv: Env,
  identity: AuthenticatedInfo,
) {
  const server = new McpServer({
    name: "learn-mcp-step-04",
    version: "1.0.0",
  });

  // RESOURCE: Read an individual note.
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const notes = await readAllNotes(workerEnv, identity);

        return {
          resources: notes.map((note) => ({
            uri: `note://${note.id}`,
            name: note.title,
            title: note.title,
            description: `Saved note. Tags: ${
              note.tags.join(", ") || "none"
            }`,
            mimeType: "text/plain",
          })),
        };
      },
    }),
    {
      title: "Saved Notes",
      description:
        "Read your individual saved notes using note:// URIs.",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const id = String(variables.id);

      const value = await workerEnv.NOTES.get(
        noteKey(identity.orgId, identity.userId, id),
      );

      const note = parseNote(value);

      if (!note) {
        throw new Error(`No note found with ID: ${id}`);
      }

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: [
              `Title: ${note.title}`,
              `ID: ${note.id}`,
              `Tags: ${note.tags.join(", ") || "none"}`,
              `Created: ${note.createdAt}`,
              `Updated: ${note.updatedAt}`,
              "",
              note.content,
            ].join("\n"),
          },
        ],
      };
    },
  );

  // PROMPT: Summarize the authenticated user's notes.
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Notes",
      description:
        "Prepare a useful summary of your saved notes. Optionally filter by tag.",
      argsSchema: z.object({
        tag: z.string().trim().min(1).max(30).optional()
          .describe("Optional tag to filter the saved notes."),
      }),
    },
    ({ tag }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Summarize my saved notes.",
              tag
                ? `Only include notes tagged "${tag}".`
                : "Include all my notes.",
              "First use the list_notes tool.",
              "Then read the corresponding note:// resources.",
              "Provide a concise summary of important information.",
              "Organize related ideas together.",
              "Do not invent information.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  // TOOL 1: List the authenticated user's notes.
  server.registerTool(
    "list_notes",
    {
      title: "List Notes",
      description:
        "List your saved notes. Optionally filter by tag and limit the results.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).default(20),
        tag: z.string().trim().min(1).max(30).optional(),
      }),
      outputSchema: ListNotesOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ limit, tag }) => {
      try {
        let notes = await readAllNotes(workerEnv, identity);

        if (tag) {
          notes = notes.filter((note) =>
            note.tags.some(
              (item) => item.toLowerCase() === tag.toLowerCase(),
            ),
          );
        }

        const selectedNotes = notes.slice(0, limit);

        const output = {
          notes: selectedNotes,
          count: selectedNotes.length,
          hasMore: notes.length > limit,
        };

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `Found ${output.count} note(s).`,
                `Has more: ${output.hasMore}`,
                "",
                ...output.notes.map((note, index) =>
                  [
                    `${index + 1}. ${note.title}`,
                    `ID: ${note.id}`,
                    `Tags: ${note.tags.join(", ") || "none"}`,
                    `Created: ${note.createdAt}`,
                    `Updated: ${note.updatedAt}`,
                    `Content: ${note.content}`,
                  ].join("\n"),
                ),
              ].join("\n\n"),
            },
          ],
          structuredContent: output,
        };
      } catch {
        return toolError("Unable to list notes. Please try again later.");
      }
    },
  );

  // TOOL 2: Get one of the authenticated user's notes.
  server.registerTool(
    "get_note",
    {
      title: "Get Note",
      description: "Retrieve one of your saved notes using its exact ID.",
      inputSchema: z.object({
        id: z.string().trim().min(1).max(100),
      }),
      outputSchema: GetNoteOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const value = await workerEnv.NOTES.get(
          noteKey(identity.orgId, identity.userId, id),
        );

        const note = parseNote(value);

        return {
          content: [
            {
              type: "text" as const,
              text: note
                ? `Retrieved note: ${note.title}`
                : `No note found with ID: ${id}`,
            },
          ],
          structuredContent: {
            found: note !== null,
            note,
          },
        };
      } catch {
        return toolError(
          "Unable to retrieve this note. Please try again later.",
        );
      }
    },
  );

  // TOOL 3: Create a note for the authenticated user.
  server.registerTool(
    "create_note",
    {
      title: "Create Note",
      description:
        "Create and save a private note with a title, content, and optional tags.",
      inputSchema: z.object({
        title: z.string().trim().min(1).max(100),
        content: z.string().trim().min(1).max(5000),
        tags: z.array(
          z.string().trim().min(1).max(30),
        ).max(5).default([]),
      }),
      outputSchema: CreateNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, content, tags }) => {
      try {
        const now = new Date().toISOString();

        const note: Note = {
          id: crypto.randomUUID(),
          title,
          content,
          tags,
          createdAt: now,
          updatedAt: now,
        };

        await workerEnv.NOTES.put(
          noteKey(identity.orgId, identity.userId, note.id),
          JSON.stringify(note),
        );

        return {
          content: [
            {
              type: "text" as const,
              text: `Note "${note.title}" created successfully. ID: ${note.id}`,
            },
          ],
          structuredContent: {
            created: true,
            note,
          },
        };
      } catch {
        return toolError(
          "Unable to create the note. Please try again later.",
        );
      }
    },
  );

  // TOOL 4: Delete one of the authenticated user's notes.
  server.registerTool(
    "delete_note",
    {
      title: "Delete Note",
      description:
        "Permanently delete one of your saved notes using its exact ID.",
      inputSchema: z.object({
        id: z.string().trim().min(1).max(100),
      }),
      outputSchema: DeleteNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const key = noteKey(identity.orgId, identity.userId, id);
        const existing = await workerEnv.NOTES.get(key);

        if (!existing) {
          return {
            content: [
              {
                type: "text" as const,
                text: `No note found with ID: ${id}`,
              },
            ],
            structuredContent: {
              deleted: false,
              id,
            },
          };
        }

        await workerEnv.NOTES.delete(key);

        return {
          content: [
            {
              type: "text" as const,
              text: `Note ${id} deleted successfully.`,
            },
          ],
          structuredContent: {
            deleted: true,
            id,
          },
        };
      } catch {
        return toolError("Unable to delete this note. Please try again later.");
      }
    },
  );

  // TOOL 5: Admin-only company member listing.
  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members",
      description:
        "List members of your company. Only company administrators can use this tool.",
      inputSchema: z.object({}),
    },
    async () => {
      if (identity.role !== "admin") {
        return toolError("Permission denied. Admin role required.");
      }

      try {
        const result = await workerEnv.learn_mcp_step_04_auth
          .prepare(
            `SELECT user.id, user.name, user.email, member.role
             FROM member
             INNER JOIN user ON user.id = member.userId
             WHERE member.organizationId = ?
             ORDER BY user.name`,
          )
          .bind(identity.orgId)
          .all<{
            id: string;
            name: string;
            email: string;
            role: string;
          }>();

        return {
          content: [
            {
              type: "text" as const,
              text: [
                `Found ${result.results.length} company member(s).`,
                "",
                ...result.results.map((member, index) =>
                  [
                    `${index + 1}. ${member.name}`,
                    `Email: ${member.email}`,
                    `ID: ${member.id}`,
                    `Role: ${member.role}`,
                  ].join("\n"),
                ),
              ].join("\n\n"),
            },
          ],
          structuredContent: {
            members: result.results,
            count: result.results.length,
          },
        };
      } catch {
        return toolError("Unable to list company members.");
      }
    },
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

    // Protected database migration endpoint.
    if (url.pathname === "/_internal/migrate") {
      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405 });
      }

      if (
        request.headers.get("Authorization") !==
        `Bearer ${workerEnv.BETTER_AUTH_SECRET}`
      ) {
        return new Response("Unauthorized", { status: 401 });
      }

      try {
        const auth = createAuth(workerEnv);

        const {
          toBeCreated,
          toBeAdded,
          runMigrations,
        } = await getMigrations(auth.options);

        await runMigrations();

        return Response.json({
          success: true,
          tablesToCreate: toBeCreated,
          changesToAdd: toBeAdded,
        });
      } catch (error) {
        console.error("Migration failed:", error);

        return Response.json(
          { success: false, error: "Migration failed" },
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

      // Create a request-specific MCP handler.
      const handler = createMcpHandler(
        (context) => {
          if (!context.authInfo) {
            throw new Error("Authenticated MCP context is required.");
          }

          return createServer(
            workerEnv,
            context.authInfo as AuthenticatedInfo,
          );
        },
        {
          legacy: "reject",
        },
      );

      // Verify the access token before processing MCP requests.
      const authenticate = requireMcpAuth(
        auth,
        async (authenticatedRequest, claims) => {
          const userId =
            typeof claims.sub === "string" ? claims.sub : null;

          const orgId =
            typeof claims.orgId === "string" ? claims.orgId : null;

          const clientId =
            typeof claims.azp === "string" ? claims.azp : null;

          const scopeClaim =
            typeof claims.scope === "string" ? claims.scope : "";

          const scopes = scopeClaim
            .split(" ")
            .filter(Boolean);

          const authorization =
            authenticatedRequest.headers.get("Authorization");

          const token = authorization?.startsWith("Bearer ")
            ? authorization.slice(7)
            : null;

          if (!userId || !orgId || !clientId || !token) {
            return new Response("Invalid access token claims", {
              status: 403,
            });
          }

          // Verify current company membership on every request.
          const membership = await workerEnv.learn_mcp_step_04_auth
            .prepare(
              `SELECT role
               FROM member
               WHERE userId = ? AND organizationId = ?
               LIMIT 1`,
            )
            .bind(userId, orgId)
            .first<{ role: string }>();

          if (
            !membership ||
            (membership.role !== "admin" &&
              membership.role !== "member")
          ) {
            return new Response("Company membership required", {
              status: 403,
            });
          }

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
            role: membership.role,
          };

          return handler.fetch(authenticatedRequest, {
            authInfo,
          });
        },
        {
          resource: getMcpResource(workerEnv),
          requiredScopes: ["mcp:tools"],
        },
      );

      return authenticate(request);
    }

    return new Response("Route not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
