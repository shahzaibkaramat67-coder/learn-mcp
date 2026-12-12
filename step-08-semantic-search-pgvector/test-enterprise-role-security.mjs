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
  const roles = await sql`
    SELECT
      rolname,
      rolsuper,
      rolbypassrls
    FROM pg_roles
    WHERE rolname = current_user
  `;

  const privileges = await sql`
    SELECT
      has_table_privilege(current_user, 'public.orders', 'SELECT')
        AS can_select_orders,
      has_table_privilege(current_user, 'public.orders', 'INSERT')
        AS can_insert_orders,
      has_table_privilege(current_user, 'public.orders', 'UPDATE')
        AS can_update_orders,
      has_table_privilege(current_user, 'public.orders', 'DELETE')
        AS can_delete_orders
  `;

  console.log("ENTERPRISE APPLICATION ROLE:");
  console.table(roles);
  console.log("ORDERS TABLE PRIVILEGES:");
  console.table(privileges);
} finally {
  await sql.end();
}
