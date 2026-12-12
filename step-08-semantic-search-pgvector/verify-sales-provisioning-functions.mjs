import { neon } from "@neondatabase/serverless";

const isEnterprise = process.argv.includes("--enterprise");
const connectionString = isEnterprise
  ? process.env.ENTERPRISE_ADMIN_DATABASE_URL
  : process.env.ADMIN_DATABASE_URL;

if (!connectionString) {
  throw new Error("Required Neon admin connection variable is missing.");
}

const sql = neon(connectionString);

const rows = await sql.query(`
  SELECT
    p.oid::regprocedure::text AS function_signature,
    pg_get_userbyid(p.proowner) AS function_owner,
    p.prosecdef AS security_definer,
    has_function_privilege(
      'learn_mcp_app',
      p.oid,
      'EXECUTE'
    ) AS app_can_execute
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'provision_company_sales_data',
      'provision_company_sales_data_unchecked'
    )
  ORDER BY p.proname;
`);

console.table(rows);
