-- 1. Insert each customer once.
INSERT INTO customers (
    org_id,
    customer_id,
    customer_name,
    customer_email,
    customer_city
)
SELECT
    org_id,
    customer_id,
    customer_name,
    customer_email,
    customer_city
FROM staging.customers_2nf;

-- 2. Create one category record per organization and category name.
INSERT INTO categories (
    org_id,
    category_id,
    category_name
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
) AS distinct_categories;

-- 3. Insert each product once and link it to its category.
INSERT INTO products (
    org_id,
    product_id,
    category_id,
    product_name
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
        org_id,
        product_name,
        product_category
    FROM staging.order_items_2nf
) AS product_data
JOIN categories AS category_data
    ON category_data.org_id = product_data.org_id
   AND category_data.category_name = product_data.product_category;

-- 4. Insert each order once.
INSERT INTO orders (
    org_id,
    order_id,
    customer_id,
    order_date
)
SELECT
    org_id,
    order_id,
    customer_id,
    order_date
FROM staging.orders_2nf;

-- 5. Link order items to normalized products.
-- Keep unit_price here to preserve the price charged at purchase time.
INSERT INTO order_items (
    org_id,
    order_id,
    line_number,
    product_id,
    quantity,
    unit_price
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
   AND product_data.product_name = item.product_name;