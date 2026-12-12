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
  const functions = await sql`
    SELECT
      p.proname AS function_name,
      pg_get_userbyid(p.proowner) AS function_owner,
      p.prosecdef AS security_definer,
      p.proconfig AS function_settings,
      p.proacl AS privileges
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'provision_company_sales_data',
        'provision_company_sales_data_unchecked',
        'register_shared_tenant',
        'update_company_settings'
      )
    ORDER BY p.proname;
  `;

  console.log("ENTERPRISE FUNCTION SECURITY:");
  console.dir(functions, { depth: null });
} finally {
  await sql.end();
}
