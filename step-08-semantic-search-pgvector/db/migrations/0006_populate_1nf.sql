INSERT INTO staging.sales_1nf (
    org_id,
    order_id,
    order_date,
    customer_id,
    customer_name,
    customer_email,
    customer_city,
    product_name,
    product_category,
    quantity,
    unit_price,
    line_total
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
    WITH ORDINALITY AS p(product_name, position);