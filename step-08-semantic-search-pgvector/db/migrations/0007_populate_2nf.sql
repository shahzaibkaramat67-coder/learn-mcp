-- 1. Store each customer once.
-- When a customer has conflicting details, use the earliest recorded row.
INSERT INTO staging.customers_2nf (
    org_id,
    customer_id,
    customer_name,
    customer_email,
    customer_city
)
SELECT DISTINCT ON (org_id, customer_id)
    org_id,
    customer_id,
    customer_name,
    customer_email,
    customer_city
FROM staging.sales_1nf
ORDER BY org_id, customer_id, order_date, row_id;

-- 2. Store each order once, referencing its customer.
INSERT INTO staging.orders_2nf (
    org_id,
    order_id,
    customer_id,
    order_date
)
SELECT DISTINCT ON (org_id, order_id)
    org_id,
    order_id,
    customer_id,
    order_date
FROM staging.sales_1nf
ORDER BY org_id, order_id, order_date, row_id;

-- 3. Store each product line under its order.
INSERT INTO staging.order_items_2nf (
    org_id,
    order_id,
    line_number,
    product_name,
    product_category,
    quantity,
    unit_price,
    line_total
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
FROM staging.sales_1nf;