import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ENTERPRISE_ADMIN_DATABASE_URL);

const rows = await sql.query(`
  SELECT
    has_table_privilege('learn_mcp_app', 'public.customers', 'SELECT') AS can_select,
    has_table_privilege('learn_mcp_app', 'public.customers', 'INSERT') AS can_insert,
    has_table_privilege('learn_mcp_app', 'public.customers', 'UPDATE') AS can_update,
    has_table_privilege('learn_mcp_app', 'public.customers', 'DELETE') AS can_delete,
    has_function_privilege(
      'learn_mcp_app',
      'public.provision_company_sales_data(text)',
      'EXECUTE'
    ) AS can_provision,
    has_table_privilege('learn_mcp_app', 'public.tenants', 'SELECT') AS can_read_tenants,
    has_table_privilege('learn_mcp_app', 'public.tenants', 'INSERT') AS can_insert_tenants,
    has_table_privilege('learn_mcp_app', 'public.company_settings', 'SELECT') AS can_read_settings,
    has_table_privilege('learn_mcp_app', 'public.company_settings', 'INSERT') AS can_insert_settings,
    has_table_privilege('learn_mcp_app', 'public.company_settings', 'UPDATE') AS can_update_settings,
    has_table_privilege('learn_mcp_app', 'public.company_settings', 'DELETE') AS can_delete_settings,
    has_function_privilege(
      'learn_mcp_app',
      'public.update_company_settings(text,character varying,smallint,numeric)',
      'EXECUTE'
    ) AS can_update_settings_function
`);

console.table(rows);

const result = rows[0];

if (
  !result.can_select ||
  result.can_insert ||
  result.can_update ||
  result.can_delete ||
  !result.can_provision ||
  !result.can_read_tenants ||
  result.can_insert_tenants ||
  !result.can_read_settings ||
  result.can_insert_settings ||
  result.can_update_settings ||
  result.can_delete_settings ||
  !result.can_update_settings_function
) {
  throw new Error("Enterprise permission verification failed.");
}

console.log("PASS: Enterprise application permissions are correctly restricted.");
