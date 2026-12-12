import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ENTERPRISE_ADMIN_DATABASE_URL);

await sql.query(`
  GRANT USAGE ON SCHEMA public, staging TO learn_mcp_app
`);

await sql.query(`
  GRANT SELECT ON
    public.categories,
    public.customers,
    public.products,
    public.orders,
    public.order_items,
    public.sales_provisioning,
    staging.flat_sales,
    staging.sales_1nf,
    staging.customers_2nf,
    staging.orders_2nf,
    staging.order_items_2nf
  TO learn_mcp_app
`);

await sql.query(`
  GRANT EXECUTE ON FUNCTION
    public.provision_company_sales_data(TEXT)
  TO learn_mcp_app
`);

console.log("Enterprise application permissions granted successfully.");
