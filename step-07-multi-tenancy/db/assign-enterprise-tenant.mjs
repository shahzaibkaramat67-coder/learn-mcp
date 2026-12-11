
import { neon } from "@neondatabase/serverless";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const projectDir = path.resolve(scriptDir, "..");

const argumentsByName = new Map();

for (let index = 2; index < process.argv.length; index += 2) {
  const name = process.argv[index];
  const value = process.argv[index + 1];

  if (!name?.startsWith("--") || value === undefined) {
    throw new Error(
      "Usage: node db/assign-enterprise-tenant.mjs --org-id <organization-id>",
    );
  }

  argumentsByName.set(name, value);
}

const orgId = argumentsByName.get("--org-id")?.trim();
const adminDatabaseUrl = process.env.ADMIN_DATABASE_URL;

if (!orgId) {
  throw new Error(
    "Usage: node db/assign-enterprise-tenant.mjs --org-id <organization-id>",
  );
}

if (!adminDatabaseUrl) {
  throw new Error("ADMIN_DATABASE_URL is required for enterprise assignment.");
}

async function getSharedAuthDatabaseName() {
  const configPath = path.join(projectDir, "wrangler.jsonc");
  const configText = await readFile(configPath, "utf8");
  const config = JSON.parse(configText);

  const database = config.d1_databases?.find(
    (entry) =>
      entry.binding === "STEP_07_AUTH_DB" ||
      entry.database_name === "learn-mcp-step-07-auth",
  );

  if (!database?.database_name) {
    throw new Error(
      "Could not find the Step 07 Better Auth D1 database in wrangler.jsonc.",
    );
  }

  return database.database_name;
}

function parseD1Results(stdout) {
  const text = stdout.trim();
  if (!text) return [];

  try {
    const parsed = JSON.parse(text);
    const batches = Array.isArray(parsed) ? parsed : [parsed];

    return batches.flatMap((batch) =>
      Array.isArray(batch?.results) ? batch.results : [],
    );
  } catch {
    return [];
  }
}

async function verifyOrganizationExists(orgId) {
  const databaseName = await getSharedAuthDatabaseName();
  const escapedOrgId = orgId.replaceAll("'", "''");

  const wranglerEntry = path.join(
    projectDir,
    "node_modules",
    "wrangler",
    "bin",
    "wrangler.js",
  );

  if (!existsSync(wranglerEntry)) {
    throw new Error(
      "Organization verification failed because Wrangler is not installed in this step.",
    );
  }

  const result = spawnSync(
    process.execPath,
    [
      wranglerEntry,
      "d1",
      "execute",
      databaseName,
      "--remote",
      "--command",
      `SELECT id FROM organization WHERE id = '${escapedOrgId}' LIMIT 1;`,
      "--json",
    ],
    {
      cwd: projectDir,
      encoding: "utf8",
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  if (result.error) {
    throw new Error(
      "Organization verification failed because Wrangler could not start.",
    );
  }

  if (result.status !== 0) {
    throw new Error(
      "Organization verification failed because the shared Better Auth D1 database could not be queried.",
    );
  }

  const rows = parseD1Results(result.stdout);

  if (!rows.some((row) => row?.id === orgId)) {
    throw new Error(
      `Organization "${orgId}" does not exist in the shared Better Auth D1 organization table. Enterprise tenant assignment was not made.`,
    );
  }
}

await verifyOrganizationExists(orgId);

const sql = neon(adminDatabaseUrl);

await sql.query(
  `
    INSERT INTO public.tenants (
      org_id,
      tier,
      database_binding_name
    )
    VALUES (
      $1,
      'enterprise',
      'HYPERDRIVE_ENTERPRISE'
    )
    ON CONFLICT (org_id) DO UPDATE SET
      tier = 'enterprise',
      database_binding_name = 'HYPERDRIVE_ENTERPRISE',
      updated_at = NOW()
  `,
  [orgId],
);

const rows = await sql.query(
  `
    SELECT org_id, tier, database_binding_name
    FROM public.tenants
    WHERE org_id = $1
  `,
  [orgId],
);

const result = rows[0];

if (
  result?.tier !== "enterprise" ||
  result?.database_binding_name !== "HYPERDRIVE_ENTERPRISE"
) {
  throw new Error("Enterprise tenant assignment verification failed.");
}

console.log("PASS: Enterprise tenant assignment verified.");
