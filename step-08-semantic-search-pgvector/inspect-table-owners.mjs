import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);

const rows = await sql.query(`
  SELECT
    schemaname,
    tablename,
    tableowner
  FROM pg_tables
  WHERE
    (schemaname = 'public' AND tablename IN (
      'categories', 'customers', 'products',
      'orders', 'order_items', 'sales_provisioning'
    ))
    OR
    (schemaname = 'staging' AND tablename IN (
      'flat_sales', 'sales_1nf', 'customers_2nf',
      'orders_2nf', 'order_items_2nf'
    ))
  ORDER BY schemaname, tablename
`);

console.table(rows);
