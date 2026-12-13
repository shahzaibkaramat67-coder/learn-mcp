import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL);

const ali = await sql.query(`
  SELECT customer_id, customer_name, customer_city
  FROM staging.flat_sales
  WHERE customer_id = 'CUST-001'
  ORDER BY order_date
`);

console.log("Ali Khan in original spreadsheet:");
console.table(ali);

const normalized = await sql.query(`
  SELECT customer_id, customer_name, customer_city
  FROM public.customers
  WHERE customer_id = 'CUST-001'
`);

console.log("Ali Khan in normalized customers table:");
console.table(normalized);

const links = await sql.query(`
  SELECT COUNT(*) AS matched_items
  FROM public.order_items oi
  JOIN public.orders o
    ON o.org_id = oi.org_id
   AND o.order_id = oi.order_id
  JOIN public.products p
    ON p.org_id = oi.org_id
   AND p.product_id = oi.product_id
`);

console.log(
  "Order items linked to valid orders and products:",
  links[0].matched_items,
);