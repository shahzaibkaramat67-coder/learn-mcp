import postgres from "postgres";
import { readFile } from "node:fs/promises";

const config = JSON.parse(
  await readFile("./wrangler.local.jsonc", "utf8")
);

const connectionString = config.hyperdrive.find(
  (item) => item.binding === "HYPERDRIVE"
).localConnectionString;

const sql = postgres(connectionString, {
  max: 1,
  prepare: false,
});

try {
  const result = await sql`
    SELECT
      current_user AS database_role,
      n.nspname AS table_schema,
      c.relname AS table_name,
      con.conname AS constraint_name,
      con.contype AS constraint_type
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class c
      ON c.oid = con.conrelid
    JOIN pg_catalog.pg_namespace n
      ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'staging')
      AND c.relname IN (
        'categories', 'customers', 'order_items',
        'orders', 'products', 'flat_sales'
      )
      AND con.contype IN ('p', 'f', 'u')
    ORDER BY n.nspname, c.relname, con.conname;
  `;

  console.log("APPLICATION ROLE CONSTRAINT VISIBILITY:");
  console.table(result);
} finally {
  await sql.end();
}
