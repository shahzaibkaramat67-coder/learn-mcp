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
  const result = await sql`
    SELECT
      n.nspname AS schema_name,
      c.relname AS table_name,
      c.relrowsecurity AS rls_enabled,
      c.relforcerowsecurity AS rls_forced,
      pg_get_userbyid(c.relowner) AS table_owner
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'staging')
      AND c.relkind = 'r'
      AND c.relname IN (
        'categories', 'company_settings', 'customers',
        'order_items', 'orders', 'products', 'sales_provisioning',
        'customers_2nf', 'flat_sales', 'order_items_2nf',
        'orders_2nf', 'sales_1nf'
      )
    ORDER BY n.nspname, c.relname
  `;

  console.table(result);
} finally {
  await sql.end();
}
