
import { neon } from "@neondatabase/serverless";

/**
 * Copies the demo company's sales data into an authenticated company.
 *
 * All inserts run in one transaction. The provisioning marker prevents
 * duplicate demo data when the same company connects again.
 */
export async function provisionCompanySalesData(
  databaseUrl: string,
  orgId: string,
): Promise<void> {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is missing.");
  }

  if (!orgId || orgId === "demo-org") {
    throw new Error("A valid company organization ID is required.");
  }

  const sql = neon(databaseUrl);

  // Create a small record of companies that have already been provisioned.
  await sql.query(`
    CREATE TABLE IF NOT EXISTS public.sales_provisioning (
      org_id TEXT PRIMARY KEY,
      provisioned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const existing = await sql.query(
    `SELECT org_id
     FROM public.sales_provisioning
     WHERE org_id = $1`,
    [orgId],
  );

  if (existing.length > 0) {
    return;
  }

  const queries = [
    // Copy the original spreadsheet rows for this company.
    sql.query(
      `INSERT INTO staging.flat_sales (
        org_id, order_id, order_date, customer_id,
        customer_name, customer_email, customer_city,
        product_names, product_categories, quantities,
        unit_prices, total_amount
      )
      SELECT
        $1, order_id, order_date, customer_id,
        customer_name, customer_email, customer_city,
        product_names, product_categories, quantities,
        unit_prices, total_amount
      FROM staging.flat_sales
      WHERE org_id = 'demo-org'`,
      [orgId],
    ),

    // 1NF: split comma-separated product details into individual rows.
    sql.query(
      `INSERT INTO staging.sales_1nf (
        org_id, order_id, order_date, customer_id,
        customer_name, customer_email, customer_city,
        product_name, product_category, quantity,
        unit_price, line_total
      )
      SELECT
        f.org_id,
        f.order_id,
        f.order_date,
        f.customer_id,
        f.customer_name,
        f.customer_email,
        f.customer_city,
        TRIM(p.product_name),
        TRIM((string_to_array(f.product_categories, ','))[p.position]),
        TRIM((string_to_array(f.quantities, ','))[p.position])::INTEGER,
        TRIM((string_to_array(f.unit_prices, ','))[p.position])::NUMERIC(12, 2),
        (
          TRIM((string_to_array(f.quantities, ','))[p.position])::INTEGER
          *
          TRIM((string_to_array(f.unit_prices, ','))[p.position])::NUMERIC(12, 2)
        )
      FROM staging.flat_sales AS f
      CROSS JOIN LATERAL
        UNNEST(string_to_array(f.product_names, ','))
        WITH ORDINALITY AS p(product_name, position)
      WHERE f.org_id = $1`,
      [orgId],
    ),

    // 2NF: store each customer once, using their earliest recorded details.
    sql.query(
      `INSERT INTO staging.customers_2nf (
        org_id, customer_id, customer_name,
        customer_email, customer_city
      )
      SELECT DISTINCT ON (org_id, customer_id)
        org_id, customer_id, customer_name,
        customer_email, customer_city
      FROM staging.sales_1nf
      WHERE org_id = $1
      ORDER BY org_id, customer_id, order_date, row_id`,
      [orgId],
    ),

    // 2NF: store each order once.
    sql.query(
      `INSERT INTO staging.orders_2nf (
        org_id, order_id, customer_id, order_date
      )
      SELECT DISTINCT ON (org_id, order_id)
        org_id, order_id, customer_id, order_date
      FROM staging.sales_1nf
      WHERE org_id = $1
      ORDER BY org_id, order_id, order_date, row_id`,
      [orgId],
    ),

    // 2NF: store each product line under its order.
    sql.query(
      `INSERT INTO staging.order_items_2nf (
        org_id, order_id, line_number, product_name,
        product_category, quantity, unit_price, line_total
      )
      SELECT
        org_id,
        order_id,
        ROW_NUMBER() OVER (
          PARTITION BY org_id, order_id
          ORDER BY row_id
        )::INTEGER,
        product_name,
        product_category,
        quantity,
        unit_price,
        line_total
      FROM staging.sales_1nf
      WHERE org_id = $1`,
      [orgId],
    ),

    // 3NF: insert customers.
    sql.query(
      `INSERT INTO customers (
        org_id, customer_id, customer_name,
        customer_email, customer_city
      )
      SELECT
        org_id, customer_id, customer_name,
        customer_email, customer_city
      FROM staging.customers_2nf
      WHERE org_id = $1`,
      [orgId],
    ),

    // 3NF: create one category per company and category name.
    sql.query(
      `INSERT INTO categories (
        org_id, category_id, category_name
      )
      SELECT
        org_id,
        'CAT-' || ROW_NUMBER() OVER (
          PARTITION BY org_id
          ORDER BY product_category
        )::TEXT,
        product_category
      FROM (
        SELECT DISTINCT org_id, product_category
        FROM staging.order_items_2nf
        WHERE org_id = $1
      ) AS distinct_categories`,
      [orgId],
    ),

    // 3NF: create products and connect each to its category.
    sql.query(
      `INSERT INTO products (
        org_id, product_id, category_id, product_name
      )
      SELECT
        product_data.org_id,
        'PROD-' || ROW_NUMBER() OVER (
          PARTITION BY product_data.org_id
          ORDER BY product_data.product_name
        )::TEXT,
        category_data.category_id,
        product_data.product_name
      FROM (
        SELECT DISTINCT
          org_id, product_name, product_category
        FROM staging.order_items_2nf
        WHERE org_id = $1
      ) AS product_data
      JOIN categories AS category_data
        ON category_data.org_id = product_data.org_id
       AND category_data.category_name = product_data.product_category`,
      [orgId],
    ),

    // 3NF: insert orders.
    sql.query(
      `INSERT INTO orders (
        org_id, order_id, customer_id, order_date
      )
      SELECT
        org_id, order_id, customer_id, order_date
      FROM staging.orders_2nf
      WHERE org_id = $1`,
      [orgId],
    ),

    // 3NF: connect each order item to its normalized product.
    // unit_price remains here to preserve the historical purchase price.
    sql.query(
      `INSERT INTO order_items (
        org_id, order_id, line_number,
        product_id, quantity, unit_price
      )
      SELECT
        item.org_id,
        item.order_id,
        item.line_number,
        product_data.product_id,
        item.quantity,
        item.unit_price
      FROM staging.order_items_2nf AS item
      JOIN products AS product_data
        ON product_data.org_id = item.org_id
       AND product_data.product_name = item.product_name
      WHERE item.org_id = $1`,
      [orgId],
    ),

    // Mark the company as provisioned only after all inserts succeed.
    sql.query(
      `INSERT INTO public.sales_provisioning (org_id)
       VALUES ($1)`,
      [orgId],
    ),
  ];

  await sql.transaction(queries);
}
