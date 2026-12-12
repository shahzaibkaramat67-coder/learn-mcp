import postgres from "postgres";
import { readFile } from "node:fs/promises";

const config = JSON.parse(
  await readFile("./wrangler.local.jsonc", "utf8")
);

const connectionString = config.hyperdrive.find(
  (item) => item.binding === "HYPERDRIVE_ENTERPRISE"
).localConnectionString;

const sql = postgres(connectionString, {
  max: 1,
  prepare: false,
});

try {
  const definitions = await sql`
    SELECT
      p.proname AS function_name,
      pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'provision_company_sales_data',
        'register_shared_tenant',
        'update_company_settings'
      )
    ORDER BY p.proname;
  `;

  for (const item of definitions) {
    console.log("\n========== " + item.function_name + " ==========\n");
    console.log(item.definition);
  }
} finally {
  await sql.end();
}
