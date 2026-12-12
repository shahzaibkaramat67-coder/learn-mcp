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
      n.nspname AS table_schema,
      c.relname AS table_name,
      con.conname AS constraint_name,
      CASE con.contype
        WHEN 'p' THEN 'PRIMARY KEY'
        WHEN 'f' THEN 'FOREIGN KEY'
        WHEN 'u' THEN 'UNIQUE'
        WHEN 'c' THEN 'CHECK'
        WHEN 'x' THEN 'EXCLUSION'
        ELSE con.contype::text
      END AS constraint_type
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'staging')
      AND c.relname IN (
        'categories', 'customers', 'order_items',
        'orders', 'products', 'flat_sales'
      )
    ORDER BY n.nspname, c.relname, con.conname;
  `;

  console.log("DATABASE CONSTRAINTS:");
  console.table(result);
} finally {
  await sql.end();
}
