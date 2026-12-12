import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);

const functions = await sql`
  SELECT
    p.proname AS function_name,
    pg_get_userbyid(p.proowner) AS owner,
    p.prosecdef AS security_definer,
    p.proacl AS privileges
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'update_company_settings',
      'register_shared_tenant',
      'provision_company_sales_data',
      'provision_company_sales_data_unchecked'
    )
  ORDER BY p.proname
`;

console.log("FUNCTION SECURITY:");
console.log(functions);
