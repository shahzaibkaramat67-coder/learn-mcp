import { neon } from "@neondatabase/serverless";

const isEnterprise = process.argv.includes("--enterprise");
const connectionString = isEnterprise
  ? process.env.ENTERPRISE_ADMIN_DATABASE_URL
  : process.env.ADMIN_DATABASE_URL;

if (!connectionString) {
  throw new Error(
    isEnterprise
      ? "ENTERPRISE_ADMIN_DATABASE_URL is required."
      : "ADMIN_DATABASE_URL is required.",
  );
}

const sql = neon(connectionString);

const rows = await sql.query(`
  SELECT
    pg_get_userbyid(p.proowner) AS function_owner,
    p.prosecdef AS security_definer,
    has_function_privilege(
      'learn_mcp_app',
      'public.register_shared_tenant(text)',
      'EXECUTE'
    ) AS app_can_execute,
    has_table_privilege(
      'learn_mcp_app',
      'public.tenants',
      'INSERT'
    ) AS app_can_insert,
    has_table_privilege(
      'learn_mcp_app',
      'public.tenants',
      'UPDATE'
    ) AS app_can_update,
    has_table_privilege(
      'learn_mcp_app',
      'public.tenants',
      'DELETE'
    ) AS app_can_delete
  FROM pg_proc p
  WHERE p.oid = 'public.register_shared_tenant(text)'::regprocedure
`);

console.table(rows);

const result = rows[0];

if (
  !result ||
  !result.security_definer ||
  !result.app_can_execute ||
  result.app_can_insert ||
  result.app_can_update ||
  result.app_can_delete
) {
  throw new Error(
    "Shared tenant registration function privilege verification failed.",
  );
}

console.log("PASS: Shared tenant registration function privileges are restricted.");
