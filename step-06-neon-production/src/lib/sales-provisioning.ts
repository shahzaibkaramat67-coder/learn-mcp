
import postgres from "postgres";

/**
 * Copies the demo company's sales data into an authenticated company.
 *
 * All inserts run in one transaction. The provisioning marker prevents
 * duplicate demo data when the same company connects again.
 *
 * The public.sales_provisioning table must already exist.
 * It is created by database migration 0009.
 */
export async function provisionCompanySalesData(
  databaseUrl: string,
  orgId: string,
): Promise<void> {
  if (!databaseUrl) {
    throw new Error("Hyperdrive connection string is missing.");
  }

  if (!orgId || orgId === "demo-org") {
    throw new Error("A valid company organization ID is required.");
  }

  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
  });

  try {
    await sql.begin(async (tx) => {
      // Set the authenticated company's RLS context for this transaction.
      await tx`SELECT set_config('app.current_org_id', ${orgId}, true)`;

      // Check whether this company has already been provisioned.
      const existing = await tx`
        SELECT org_id
        FROM public.sales_provisioning
        WHERE org_id = ${orgId}
      `;

      if (existing.length > 0) {
        return;
      }

      // Copy the original spreadsheet rows for this company.
      await tx`
        INSERT INTO staging.flat_sales (
          org_id, order_id, order_date, customer_id,
          customer_name, customer_email, customer_city,
          product_names, product_categories, quantities,
          unit_prices, total_amount
        )
        SELECT
          ${orgId}, order_id, order_date, customer_id,
          customer_name, customer_email, customer_city,
          product_names, product_categories, quantities,
          unit_prices, total_amount
        FROM staging.flat_sales
        WHERE org_id = 'demo-org'
      `;

      // 1NF: split comma-separated product details into individual rows.
      await tx`
        INSERT INTO staging.sales_1nf (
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
        WHERE f.org_id = ${orgId}
      `;

      // 2NF: store each customer once, using their earliest recorded details.
      await tx`
        INSERT INTO staging.customers_2nf (
          org_id, customer_id, customer_name,
          customer_email, customer_city
        )
        SELECT DISTINCT ON (org_id, customer_id)
          org_id, customer_id, customer_name,
          customer_email, customer_city
        FROM staging.sales_1nf
        WHERE org_id = ${orgId}
        ORDER BY org_id, customer_id, order_date, row_id
      `;

      // 2NF: store each order once.
      await tx`
        INSERT INTO staging.orders_2nf (
          org_id, order_id, customer_id, order_date
        )
        SELECT DISTINCT ON (org_id, order_id)
          org_id, order_id, customer_id, order_date
        FROM staging.sales_1nf
        WHERE org_id = ${orgId}
        ORDER BY org_id, order_id, order_date, row_id
      `;

      // 2NF: store each product line under its order.
      await tx`
        INSERT INTO staging.order_items_2nf (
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
        WHERE org_id = ${orgId}
      `;

      // 3NF: insert customers.
      await tx`
        INSERT INTO customers (
          org_id, customer_id, customer_name,
          customer_email, customer_city
        )
        SELECT
          org_id, customer_id, customer_name,
          customer_email, customer_city
        FROM staging.customers_2nf
        WHERE org_id = ${orgId}
      `;

      // 3NF: create one category per company and category name.
      await tx`
        INSERT INTO categories (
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
          WHERE org_id = ${orgId}
        ) AS distinct_categories
      `;

      // 3NF: create products and connect each to its category.
      await tx`
        INSERT INTO products (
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
          WHERE org_id = ${orgId}
        ) AS product_data
        JOIN categories AS category_data
          ON category_data.org_id = product_data.org_id
         AND category_data.category_name = product_data.product_category
      `;

      // 3NF: insert orders.
      await tx`
        INSERT INTO orders (
          org_id, order_id, customer_id, order_date
        )
        SELECT
          org_id, order_id, customer_id, order_date
        FROM staging.orders_2nf
        WHERE org_id = ${orgId}
      `;

      // 3NF: connect each order item to its normalized product.
      // unit_price preserves the historical purchase price.
      await tx`
        INSERT INTO order_items (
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
        WHERE item.org_id = ${orgId}
      `;

      // Mark the company as provisioned only after all inserts succeed.
      await tx`
        INSERT INTO public.sales_provisioning (org_id)
        VALUES (${orgId})
      `;
    });
  } finally {
    await sql.end();
  }
}
