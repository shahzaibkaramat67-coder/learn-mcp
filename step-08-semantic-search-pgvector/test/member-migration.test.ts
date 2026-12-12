import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectDir = path.resolve(__dirname, "..");

describe("D1 administrator guards", () => {
  it("creates delete and demotion triggers for compound admin roles", async () => {
    const migration = await readFile(
      path.join(projectDir, "migrations", "0002_member_administrator_guards.sql"),
      "utf8",
    );

    expect(migration).toContain("BEFORE DELETE ON member");
    expect(migration).toContain("BEFORE UPDATE OF role ON member");
    expect(migration).toContain("Cannot remove the last administrator");
    expect(migration).toContain("Cannot demote the last administrator");
    expect(migration).toContain("replace(");
    expect(migration).toContain("lower(");
    expect(migration).toContain("char(9)");
  });

  it("contains the concurrent remove/demote invariant in database triggers", async () => {
    const migration = await readFile(
      path.join(projectDir, "migrations", "0002_member_administrator_guards.sql"),
      "utf8",
    );

    expect(migration).toContain("BEFORE DELETE ON member");
    expect(migration).toContain("BEFORE UPDATE OF role ON member");
    expect(migration).toContain("SELECT COUNT(*)");
    expect(migration).toContain("RAISE(ABORT");
  });

  it("adds removal audit and provisioning reconciliation tables", async () => {
    const migration = await readFile(
      path.join(projectDir, "migrations", "0002_member_administrator_guards.sql"),
      "utf8",
    );

    expect(migration).toContain("CREATE TABLE IF NOT EXISTS tenant_provisioning_pending");
    expect(migration).toContain("CREATE TABLE IF NOT EXISTS member_removal_audit");
  });
});

describe("tenant provisioning migration", () => {
  it("uses a fixed shared registration function with least privilege", async () => {
    const migration = await readFile(
      path.join(projectDir, "db", "migrations", "0014_register_shared_tenants.sql"),
      "utf8",
    );

    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).toContain("SET search_path = pg_catalog");
    expect(migration).toContain("'shared'");
    expect(migration).toContain("'HYPERDRIVE'");
    expect(migration).toContain("ON CONFLICT (org_id) DO NOTHING");
    expect(migration).toContain("REVOKE ALL ON FUNCTION");
    expect(migration).toContain("FROM PUBLIC");
    expect(migration).toContain("GRANT EXECUTE");
  });

  it("does not grant the app role direct tenant writes", async () => {
    const migration = await readFile(
      path.join(projectDir, "db", "migrations", "0014_register_shared_tenants.sql"),
      "utf8",
    );

    expect(migration).toContain(
      "REVOKE INSERT, UPDATE, DELETE ON public.tenants FROM learn_mcp_app",
    );
    expect(migration).not.toMatch(
      /GRANT\s+(INSERT|UPDATE|DELETE)[\s\S]*ON public\.tenants\s+TO learn_mcp_app/i,
    );
  });

  it("does not accept enterprise tier or binding parameters", async () => {
    const migration = await readFile(
      path.join(projectDir, "db", "migrations", "0014_register_shared_tenants.sql"),
      "utf8",
    );

    expect(migration).not.toContain("p_tier");
    expect(migration).not.toContain("p_database_binding_name");
  });

  it("documents function ownership verification and enterprise preservation", async () => {
    const migration = await readFile(
      path.join(projectDir, "db", "migrations", "0014_register_shared_tenants.sql"),
      "utf8",
    );

    expect(migration).toContain("MANUAL OWNER VERIFICATION REQUIRED");
    expect(migration).toContain("pg_get_userbyid");
    expect(migration).toContain("ON CONFLICT (org_id) DO NOTHING");
  });
});

describe("Better Auth adapter cleanup", () => {
  it("uses deleteMember and preserves team cleanup in the installed adapter", async () => {
    const adapter = await readFile(
      path.join(
        projectDir,
        "node_modules",
        "better-auth",
        "dist",
        "plugins",
        "organization",
        "adapter.mjs",
      ),
      "utf8",
    );

    expect(adapter).toContain("deleteMember:");
    expect(adapter).toContain("runWithTransaction");
    expect(adapter).toContain("deleteMany");
    expect(adapter).toContain("teamMember");
  });
});

describe("sales provisioning tenant context migration", () => {
  it("creates a secure wrapper and removes direct app-role access", async () => {
    const migration = await readFile(
      path.join(
        projectDir,
        "db",
        "migrations",
        "0015_secure_sales_provisioning_context.sql",
      ),
      "utf8",
    );

    expect(migration).toContain("current_setting('app.current_org_id', true)");
    expect(migration).toContain("IS DISTINCT FROM p_org_id");
    expect(migration).toContain(
      "Company sales provisioning tenant context mismatch.",
    );
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.provision_company_sales_data_unchecked(TEXT)",
    );
    expect(migration).toContain(
      "GRANT EXECUTE ON FUNCTION public.provision_company_sales_data(TEXT)",
    );
  });

  it("updates the baseline migration to verify context for fresh databases", async () => {
    const migration = await readFile(
      path.join(
        projectDir,
        "db",
        "migrations",
        "0010_secure_company_provisioning.sql",
      ),
      "utf8",
    );

    expect(migration).toContain("current_setting('app.current_org_id', true)");
    expect(migration).toContain("IS DISTINCT FROM p_org_id");
  });
});

describe("organization provisioning integration", () => {
  it("uses afterCreateOrganization and records failures for reconciliation", async () => {
    const auth = await readFile(
      path.join(projectDir, "src", "lib", "auth.ts"),
      "utf8",
    );

    expect(auth).toContain("afterCreateOrganization");
    expect(auth).toContain("provisionSharedTenant");
    expect(auth).toContain("recordTenantProvisioningFailure");
  });

  it("does not expose enterprise selection in organization creation", async () => {
    const auth = await readFile(
      path.join(projectDir, "src", "lib", "auth.ts"),
      "utf8",
    );
    const provisioning = await readFile(
      path.join(projectDir, "src", "lib", "tenant-provisioning.ts"),
      "utf8",
    );

    expect(auth).not.toContain("HYPERDRIVE_ENTERPRISE");
    expect(provisioning).not.toContain("HYPERDRIVE_ENTERPRISE");
  });

  it("keeps the reconciliation process behind a secret-protected route", async () => {
    const index = await readFile(
      path.join(projectDir, "src", "index.ts"),
      "utf8",
    );

    expect(index).toContain("/_internal/reconcile-tenants");
    expect(index).toContain("BETTER_AUTH_SECRET");
  });

  it("provides a trusted enterprise assignment script without MCP or user-tier input", async () => {
    const enterpriseScript = await readFile(
      path.join(
        projectDir,
        "db",
        "assign-enterprise-tenant.mjs",
      ),
      "utf8",
    );
    const provisioning = await readFile(
      path.join(projectDir, "src", "lib", "tenant-provisioning.ts"),
      "utf8",
    );

    expect(enterpriseScript).toContain("HYPERDRIVE_ENTERPRISE");
    expect(enterpriseScript).toContain("ADMIN_DATABASE_URL");
    expect(enterpriseScript).toContain("--org-id");
    expect(provisioning).not.toContain("HYPERDRIVE_ENTERPRISE");
  });
});
