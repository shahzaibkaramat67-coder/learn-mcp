import { neon } from "@neondatabase/serverless";

const targets = [
  ["public", "customers"],
  ["public", "categories"],
  ["public", "products"],
  ["public", "orders"],
  ["public", "order_items"],
  ["public", "company_settings"],
  ["public", "tenants"],
  ["public", "policy_documents"],
  ["public", "policy_passages"],
  ["staging", "flat_sales"],
];

for (const [label, url] of [
  ["SHARED", process.env.ADMIN_DATABASE_URL],
  ["ENTERPRISE", process.env.ENTERPRISE_ADMIN_DATABASE_URL],
]) {
  if (!url) throw new Error(`${label} connection string is missing`);

  const sql = neon(url);

  console.log(`\n===== ${label}: APPLICATION ROLE PERMISSIONS =====`);

  const role = await sql.query(`
    SELECT rolname, rolsuper, rolcreatedb, rolcreaterole
    FROM pg_roles
    WHERE rolname = 'learn_mcp_app'
  `);
  console.table(role);

  const schemas = await sql.query(`
    SELECT
      has_schema_privilege('learn_mcp_app', 'public', 'USAGE') AS public_usage,
      has_schema_privilege('learn_mcp_app', 'staging', 'USAGE') AS staging_usage
  `);
  console.table(schemas);

  const permissions = await sql.query(`
    SELECT
      table_schema,
      table_name,
      has_table_privilege(
        'learn_mcp_app',
        format('%I.%I', table_schema, table_name),
        'SELECT'
      ) AS can_select,
      has_table_privilege(
        'learn_mcp_app',
        format('%I.%I', table_schema, table_name),
        'INSERT'
      ) AS can_insert,
      has_table_privilege(
        'learn_mcp_app',
        format('%I.%I', table_schema, table_name),
        'UPDATE'
      ) AS can_update,
      has_table_privilege(
        'learn_mcp_app',
        format('%I.%I', table_schema, table_name),
        'DELETE'
      ) AS can_delete
    FROM information_schema.tables
    WHERE (table_schema, table_name) IN (
      SELECT * FROM unnest(
        ARRAY[
          'public','public','public','public','public',
          'public','public','public','public','staging'
        ],
        ARRAY[
          'customers','categories','products','orders','order_items',
          'company_settings','tenants','policy_documents',
          'policy_passages','flat_sales'
        ]
      )
    )
    ORDER BY table_schema, table_name
  `);
  console.table(permissions);
}
