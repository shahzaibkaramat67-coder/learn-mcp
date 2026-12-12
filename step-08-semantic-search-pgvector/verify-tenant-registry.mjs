import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL);

const rows = await sql.query(`
  SELECT
    current_user AS connected_role,
    to_regclass('public.tenants') IS NOT NULL AS table_exists,
    has_table_privilege(current_user, 'public.tenants', 'SELECT') AS can_select,
    has_table_privilege(current_user, 'public.tenants', 'INSERT') AS can_insert,
    has_table_privilege(current_user, 'public.tenants', 'UPDATE') AS can_update,
    has_table_privilege(current_user, 'public.tenants', 'DELETE') AS can_delete,
    to_regclass('public.company_settings') IS NOT NULL AS settings_table_exists,
    has_table_privilege(current_user, 'public.company_settings', 'SELECT') AS can_read_settings,
    has_table_privilege(current_user, 'public.company_settings', 'INSERT') AS can_insert_settings,
    has_table_privilege(current_user, 'public.company_settings', 'UPDATE') AS can_update_settings,
    has_table_privilege(current_user, 'public.company_settings', 'DELETE') AS can_delete_settings,
    has_function_privilege(
      current_user,
      'public.update_company_settings(text,character varying,smallint,numeric)',
      'EXECUTE'
    ) AS can_update_settings_function
`);

console.table(rows);

const result = rows[0];

if (
  result.connected_role !== "learn_mcp_app" ||
  !result.table_exists ||
  !result.can_select ||
  result.can_insert ||
  result.can_update ||
  result.can_delete ||
  !result.settings_table_exists ||
  !result.can_read_settings ||
  result.can_insert_settings ||
  result.can_update_settings ||
  result.can_delete_settings ||
  !result.can_update_settings_function
) {
  throw new Error("Shared application permission verification failed.");
}

console.log("PASS: Shared tenant registry and company settings permissions are correctly restricted.");
