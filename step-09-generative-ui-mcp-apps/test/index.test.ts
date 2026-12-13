
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import administratorMigration from "../migrations/0002_member_administrator_guards.sql?raw";
import retiredSsoMigration from "../migrations/0001_add_sso_provider.sql?raw";

function splitD1Migration(sql: string): string[] {
  const dropStatements =
    sql.match(/DROP TRIGGER IF EXISTS [^;]+;/gi) ?? [];
  const triggerStatements =
    sql.match(/CREATE TRIGGER[\s\S]*?END;/gi) ?? [];
  const tableStatements =
    sql.match(/CREATE TABLE IF NOT EXISTS[\s\S]*?;/gi) ?? [];

  return [...dropStatements, ...triggerStatements, ...tableStatements];
}

async function sendRequest(
  path: string,
  method = "GET",
  headers?: HeadersInit,
): Promise<Response> {
  return SELF.fetch(`http://localhost${path}`, {
    method,
    headers,
  });
}

describe("Step 09 Worker Authorization", () => {
  it("initializes Better Auth first, then applies non-duplicating custom D1 migrations", async () => {
    const database = env.STEP_09_AUTH_DB;
const ssoBefore = await database
      .prepare(
        `SELECT COUNT(*) AS count FROM sqlite_master
         WHERE type = 'table' AND name = 'ssoProvider'`,
      )
      .first<{ count: number }>();
    expect(ssoBefore?.count).toBe(0);

    const wrongSecretResponse = await sendRequest(
      "/_internal/run-auth-migrations",
      "POST",
      { Authorization: "Bearer deliberately-wrong-secret" },
    );
    expect(wrongSecretResponse.status).toBe(401);

    const migrationResponse = await sendRequest(
      "/_internal/run-auth-migrations",
      "POST",
      { Authorization: "Bearer local-test-execution-secret" },
    );

    expect(migrationResponse.status).toBe(200);

    const migrationResult = (await migrationResponse.json()) as {
      success: boolean;
      executionPerformed: boolean;
    };

    expect(migrationResult).toMatchObject({
      success: true,
      executionPerformed: true,
    });

    const ssoAfterRuntimeMigration = await database
      .prepare(
        `SELECT COUNT(*) AS count FROM sqlite_master
         WHERE type = 'table' AND name = 'ssoProvider'`,
      )
      .first<{ count: number }>();
    expect(ssoAfterRuntimeMigration?.count).toBe(1);

    const ssoColumns = await database
      .prepare('PRAGMA table_info("ssoProvider")')
      .all<{ name: string }>();
    expect(ssoColumns.results.map((column) => column.name)).toEqual([
      "id",
      "issuer",
      "oidcConfig",
      "samlConfig",
      "userId",
      "providerId",
      "organizationId",
      "domain",
    ]);

    await database.exec(retiredSsoMigration);

    for (const statement of splitD1Migration(administratorMigration)) {
      await database.prepare(statement).run();
    }

    const customObjects = await database
      .prepare(
        `SELECT name, type, sql FROM sqlite_master
         WHERE name IN (
           'prevent_last_administrator_delete',
           'prevent_last_administrator_demotion',
           'tenant_provisioning_pending',
           'member_removal_audit'
         )
         ORDER BY name`,
      )
      .all<{ name: string; type: string; sql: string }>();

    expect(customObjects.results).toHaveLength(4);

    expect(
      customObjects.results
        .filter((object) => object.type === "trigger")
        .map((object) => object.sql)
        .join("\n"),
    ).toContain("Cannot remove the last administrator");

    expect(
      customObjects.results
        .filter((object) => object.type === "trigger")
        .map((object) => object.sql)
        .join("\n"),
    ).toContain("Cannot demote the last administrator");

    const pendingColumns = await database
      .prepare("PRAGMA table_info(tenant_provisioning_pending)")
      .all<{ name: string }>();

    expect(pendingColumns.results.map((column) => column.name)).toEqual([
      "orgId",
      "reason",
      "attempts",
      "createdAt",
      "updatedAt",
    ]);

    const auditColumns = await database
      .prepare("PRAGMA table_info(member_removal_audit)")
      .all<{ name: string }>();

    expect(auditColumns.results.map((column) => column.name)).toEqual([
      "id",
      "orgId",
      "removedMemberId",
      "removedUserId",
      "removedByUserId",
      "createdAt",
    ]);

    const ssoAfterWranglerMigration = await database
      .prepare(
        `SELECT COUNT(*) AS count FROM sqlite_master
         WHERE type = 'table' AND name = 'ssoProvider'`,
      )
      .first<{ count: number }>();

    expect(ssoAfterWranglerMigration?.count).toBe(1);

    const timestamp = Date.now();

    await database
      .prepare(
        `INSERT INTO "user" (
           id, name, email, emailVerified, createdAt, updatedAt
         ) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        "user-admin",
        "Admin",
        "admin@example.test",
        0,
        timestamp,
        timestamp,
      )
      .run();

    await database
      .prepare(
        `INSERT INTO organization (id, name, slug, createdAt)
         VALUES (?, ?, ?, ?)`,
      )
      .bind("org-test", "Test Company", "test-company", timestamp)
      .run();

    await database
      .prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(
        "member-admin",
        "org-test",
        "user-admin",
        "admin",
        timestamp,
      )
      .run();

    await expect(
      database
        .prepare("DELETE FROM member WHERE id = ?")
        .bind("member-admin")
        .run(),
    ).rejects.toThrow("Cannot remove the last administrator");

    await expect(
      database
        .prepare("UPDATE member SET role = ? WHERE id = ?")
        .bind("member", "member-admin")
        .run(),
    ).rejects.toThrow("Cannot demote the last administrator");
  });

  it("should reject unauthenticated MCP requests", async () => {
    const response = await sendRequest("/mcp", "POST", {
      "Content-Type": "application/json",
    });

    expect(response.status).toBe(401);
  });

  it("should reject unauthenticated GET requests to the MCP endpoint", async () => {
    const response = await sendRequest("/mcp", "GET");

    expect(response.status).toBe(401);
  });

  it("should reject unauthorized auth migration execution", async () => {
    const response = await sendRequest(
      "/_internal/run-auth-migrations",
      "POST",
    );

    expect(response.status).toBe(401);
  });

  it("should reject GET requests to the auth migration execution endpoint", async () => {
    const response = await sendRequest(
      "/_internal/run-auth-migrations",
      "GET",
    );

    expect(response.status).toBe(405);
  });
  it("should reject unauthorized tenant reconciliation", async () => {
    const response = await sendRequest(
      "/_internal/reconcile-tenants",
      "POST",
    );

    expect(response.status).toBe(401);
  });

  it("should reject incorrect tenant reconciliation secrets", async () => {
    const response = await sendRequest(
      "/_internal/reconcile-tenants",
      "POST",
      { Authorization: "Bearer deliberately-wrong-secret" },
    );

    expect(response.status).toBe(401);
  });

  it("should reject GET requests to tenant reconciliation", async () => {
    const response = await sendRequest(
      "/_internal/reconcile-tenants",
      "GET",
    );

    expect(response.status).toBe(405);
  });

  it("should reject unauthorized migration diagnostics", async () => {
    const response = await sendRequest(
      "/_internal/migration-diagnostics",
      "GET",
    );

    expect(response.status).toBe(401);
  });

  it("should reject POST requests to the migration diagnostics endpoint", async () => {
    const response = await sendRequest(
      "/_internal/migration-diagnostics",
      "POST",
    );

    expect(response.status).toBe(405);
  });

  it("should return 404 for unknown routes", async () => {
    const response = await sendRequest("/unknown-route");

    expect(response.status).toBe(404);
  });

  it("should expose OAuth authorization server metadata", async () => {
    const response = await sendRequest(
      "/api/auth/.well-known/oauth-authorization-server",
    );

    expect(response.status).toBe(200);

    const metadata = (await response.json()) as {
      authorization_endpoint?: string;
      token_endpoint?: string;
    };

    expect(metadata.authorization_endpoint).toBeDefined();
    expect(metadata.token_endpoint).toBeDefined();
  });

  it("should expose protected resource metadata", async () => {
    const response = await sendRequest(
      "/.well-known/oauth-protected-resource",
    );

    expect(response.status).toBe(200);

    const metadata = (await response.json()) as {
      resource?: string;
      authorization_servers?: string[];
    };

    expect(metadata.resource).toBe(
      "http://127.0.0.1:8787/mcp",
    );
    expect(metadata.authorization_servers).toBeDefined();
    expect(metadata.authorization_servers?.length).toBeGreaterThan(0);
    expect(metadata.authorization_servers?.[0]).toBe(
      "http://127.0.0.1:8787/api/auth",
    );
  });
});
