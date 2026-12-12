import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);

const definitions = await sql`
  SELECT
    p.proname AS function_name,
    pg_get_functiondef(p.oid) AS definition
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.proname IN (
      'provision_company_sales_data',
      'register_shared_tenant',
      'update_company_settings'
    )
  ORDER BY p.proname
`;

for (const item of definitions) {
  console.log("\\n========== " + item.function_name + " ==========");
  console.log(item.definition);
}
