import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is missing.");
}

const sql = neon(process.env.DATABASE_URL);

const rows = await sql.query(`
  SELECT
    current_user AS connected_role,
    current_setting('app.current_org_id', true) AS tenant_context,
    has_function_privilege(
      current_user,
      'public.provision_company_sales_data(text)',
      'EXECUTE'
    ) AS can_provision
`);

console.table(rows);