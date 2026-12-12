
import { sso } from "@better-auth/sso";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const projectDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const projectFile = (relativePath: string) =>
  path.join(projectDir, relativePath);

async function readActiveRuntimeTextFiles(
  directory: string,
): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      if (
        entry.isDirectory() &&
        [".git", ".wrangler", "node_modules", "migrations"].includes(
          entry.name,
        )
      ) {
        return [];
      }

      const entryPath = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        return readActiveRuntimeTextFiles(entryPath);
      }

      if (
        entry.isFile() &&
        /\.(?:ts|tsx|js|mjs|html)$/.test(entry.name)
      ) {
        return [await readFile(entryPath, "utf8")];
      }

      return [];
    }),
  );

  return files.flat();
}

describe("Step 08 D1 independence", () => {
  it("binds only the dedicated local Step 08 D1 resource", async () => {
    const config = JSON.parse(
      await readFile(projectFile("wrangler.jsonc"), "utf8"),
    ) as {
      d1_databases: Array<{
        binding: string;
        database_name: string;
        database_id: string;
        remote?: boolean;
      }>;
    };

    const binding = config.d1_databases[0];

    const [runtimeFiles, configFiles] = await Promise.all([
      Promise.all(
        ["src", "public", "db"].map((directory) =>
          readActiveRuntimeTextFiles(projectFile(directory)),
        ),
      ),
      Promise.all(
        [
          "wrangler.jsonc",
          "wrangler.test.jsonc",
          "worker-configuration.d.ts",
          "package.json",
          "tsconfig.json",
        ].map((file) => readFile(projectFile(file), "utf8")),
      ),
    ]);

    const files = [...runtimeFiles.flat(), ...configFiles];
    const previousBinding = ["learn", "mcp", "step", "04", "auth"].join("_");
    const previousDatabase = ["learn", "mcp", "step", "04", "auth"].join("-");

    expect(config.d1_databases).toHaveLength(1);
    expect(binding.binding).toBe("STEP_08_AUTH_DB");
    expect(binding.database_name).toBe("learn-mcp-step-08-auth");
    expect(binding.database_id).toBe("30305ff6-3a6f-464d-ac8e-5131e6e9cadb");
    expect(binding.remote).toBe(false);
    expect(files.join("\n")).not.toContain(previousBinding);
    expect(files.join("\n")).not.toContain(previousDatabase);
  });

  it("configures all installed auth plugins on the Step 08 D1-backed instance", async () => {
    const authSource = await readFile(projectFile("src/lib/auth.ts"), "utf8");

    expect(authSource).toContain("database: env.STEP_08_AUTH_DB");
    expect(authSource).toContain("plugins: [");
    expect(authSource).toContain("jwt(");
    expect(authSource).toContain("mcp(");
    expect(authSource).toContain("organization(");
    expect(authSource).toContain("sso()");
  });

  it("verifies the installed SSO plugin owns the ssoProvider schema", async () => {
    const pluginSchema = sso().schema?.ssoProvider;

    expect(pluginSchema?.modelName).toBe("ssoProvider");
    expect(Object.keys(pluginSchema?.fields ?? {})).toEqual([
      "issuer",
      "oidcConfig",
      "samlConfig",
      "userId",
      "providerId",
      "organizationId",
      "domain",
    ]);

    const installedPluginSource = await readFile(
      projectFile("node_modules/@better-auth/sso/dist/index.mjs"),
      "utf8",
    );

    expect(installedPluginSource).toContain(
      '?? options?.schema?.ssoProvider?.modelName ?? "ssoProvider"',
    );

    for (const field of Object.keys(pluginSchema?.fields ?? {})) {
      expect(installedPluginSource).toContain(
        `ssoProvider?.fields?.${field}`,
      );
    }

    const retiredSsoMigration = await readFile(
      projectFile("migrations/0001_add_sso_provider.sql"),
      "utf8",
    );

    expect(retiredSsoMigration).not.toMatch(/CREATE\s+TABLE/i);
    expect(retiredSsoMigration).toContain("SELECT 1");
  });

  it("uses the Step 08 D1 binding for login hooks, membership, removal and reconciliation", async () => {
    const [authSource, workerSource, enterpriseScript] = await Promise.all([
      readFile(projectFile("src/lib/auth.ts"), "utf8"),
      readFile(projectFile("src/index.ts"), "utf8"),
      readFile(projectFile("db/assign-enterprise-tenant.mjs"), "utf8"),
    ]);

    expect(authSource).toContain("database: env.STEP_08_AUTH_DB");
    expect(authSource).toMatch(/env\.STEP_08_AUTH_DB\s*\.prepare/);
    expect(authSource).toContain("env.STEP_08_AUTH_DB,");
    expect(workerSource).toContain(
      "authDatabase: workerEnv.STEP_08_AUTH_DB",
    );
    expect(workerSource).toContain(
      "const membership = await workerEnv.STEP_08_AUTH_DB",
    );
    expect(workerSource).toContain("parseTenantRole(membership.role)");
    expect(workerSource).toMatch(
      /workerEnv\.STEP_08_AUTH_DB,\s+identity/,
    );
    expect(enterpriseScript).toContain(
      'entry.binding === "STEP_08_AUTH_DB"',
    );
    expect(enterpriseScript).toContain(
      'entry.database_name === "learn-mcp-step-08-auth"',
    );
  });

  it("keeps the Step 08 issuer and MCP resource explicit", async () => {
    const workerSource = await readFile(
      projectFile("src/index.ts"),
      "utf8",
    );
    const authSource = await readFile(
      projectFile("src/lib/auth.ts"),
      "utf8",
    );

    expect(workerSource).toContain("issuer: getOAuthIssuer(workerEnv)");
    expect(workerSource).toContain("resource: getMcpResource(workerEnv)");
    expect(authSource).toContain("resource: getMcpResource(env)");
    expect(authSource).toContain(
      'new URL("/api/auth", env.BETTER_AUTH_URL)',
    );
    expect(authSource).toContain(
      'new URL("/api/auth/jwks", env.BETTER_AUTH_URL)',
    );
  });
});
