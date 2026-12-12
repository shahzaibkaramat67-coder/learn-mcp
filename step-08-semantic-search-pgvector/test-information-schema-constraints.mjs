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
      tc.table_schema,
      tc.table_name,
      tc.constraint_type,
      tc.constraint_name
    FROM information_schema.table_constraints AS tc
    WHERE tc.constraint_type IN (
      'PRIMARY KEY',
      'FOREIGN KEY',
      'UNIQUE'
    )
      AND (
        (tc.table_schema = 'staging' AND tc.table_name IN (
          'flat_sales',
          'sales_1nf',
          'customers_2nf',
          'orders_2nf',
          'order_items_2nf'
        ))
        OR
        (tc.table_schema = 'public' AND tc.table_name IN (
          'customers',
          'categories',
          'products',
          'orders',
          'order_items'
        ))
      )
    ORDER BY tc.table_schema, tc.table_name, tc.constraint_name;
  `;

  console.log("INFORMATION_SCHEMA CONSTRAINTS:");
  console.table(result);
} finally {
  await sql.end();
}
