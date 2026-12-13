
CREATE OR REPLACE FUNCTION public.provision_company_sales_data(
    p_org_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
BEGIN
    IF pg_catalog.current_setting('app.current_org_id', true)
       IS DISTINCT FROM p_org_id THEN
        RAISE EXCEPTION 'Company sales provisioning tenant context mismatch.';
    END IF;

    -- Reject invalid organization IDs.
    IF p_org_id IS NULL
       OR BTRIM(p_org_id) = ''
       OR p_org_id = 'demo-org' THEN
        RAISE EXCEPTION 'A valid company organization ID is required.';
    END IF;

    -- Serialize provisioning requests for this organization.
    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext(p_org_id)::BIGINT
    );

    -- Stop if this organization has already been provisioned.
    IF EXISTS (
        SELECT 1
        FROM public.sales_provisioning
        WHERE org_id = p_org_id
    ) THEN
        RETURN;
    END IF;

    -- Copy original spreadsheet rows.
    INSERT INTO staging.flat_sales (
        org_id, order_id, order_date, customer_id,
        customer_name, customer_email, customer_city,
        product_names, product_categories, quantities,
        unit_prices, total_amount
    )
    SELECT
        p_org_id, order_id, order_date, customer_id,
        customer_name, customer_email, customer_city,
        product_names, product_categories, quantities,
        unit_prices, total_amount
    FROM staging.flat_sales
    WHERE org_id = 'demo-org';

    -- 1NF: split comma-separated product details.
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
        pg_catalog.BTRIM(p.product_name),
        pg_catalog.BTRIM((pg_catalog.string_to_array(f.product_categories, ','))[p.position]),
        pg_catalog.BTRIM((pg_catalog.string_to_array(f.quantities, ','))[p.position])::INTEGER,
        pg_catalog.BTRIM((pg_catalog.string_to_array(f.unit_prices, ','))[p.position])::NUMERIC(12, 2),
        (
            pg_catalog.BTRIM((pg_catalog.string_to_array(f.quantities, ','))[p.position])::INTEGER
            *
            pg_catalog.BTRIM((pg_catalog.string_to_array(f.unit_prices, ','))[p.position])::NUMERIC(12, 2)
        )
    FROM staging.flat_sales AS f
    CROSS JOIN LATERAL
        pg_catalog.UNNEST(pg_catalog.string_to_array(f.product_names, ','))
        WITH ORDINALITY AS p(product_name, position)
    WHERE f.org_id = p_org_id;

    -- 2NF: customers.
    INSERT INTO staging.customers_2nf (
        org_id, customer_id, customer_name,
        customer_email, customer_city
    )
    SELECT DISTINCT ON (org_id, customer_id)
        org_id, customer_id, customer_name,
        customer_email, customer_city
    FROM staging.sales_1nf
    WHERE org_id = p_org_id
    ORDER BY org_id, customer_id, order_date, row_id;

    -- 2NF: orders.
    INSERT INTO staging.orders_2nf (
        org_id, order_id, customer_id, order_date
    )
    SELECT DISTINCT ON (org_id, order_id)
        org_id, order_id, customer_id, order_date
    FROM staging.sales_1nf
    WHERE org_id = p_org_id
    ORDER BY org_id, order_id, order_date, row_id;

    -- 2NF: order items.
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
    WHERE org_id = p_org_id;

    -- 3NF: customers.
    INSERT INTO public.customers (
        org_id, customer_id, customer_name,
        customer_email, customer_city
    )
    SELECT
        org_id, customer_id, customer_name,
        customer_email, customer_city
    FROM staging.customers_2nf
    WHERE org_id = p_org_id;

    -- 3NF: categories.
    INSERT INTO public.categories (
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
        WHERE org_id = p_org_id
    ) AS distinct_categories;

    -- 3NF: products.
    INSERT INTO public.products (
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
        WHERE org_id = p_org_id
    ) AS product_data
    JOIN public.categories AS category_data
      ON category_data.org_id = product_data.org_id
     AND category_data.category_name = product_data.product_category;

    -- 3NF: orders.
    INSERT INTO public.orders (
        org_id, order_id, customer_id, order_date
    )
    SELECT
        org_id, order_id, customer_id, order_date
    FROM staging.orders_2nf
    WHERE org_id = p_org_id;

    -- 3NF: order items.
    INSERT INTO public.order_items (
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
    JOIN public.products AS product_data
      ON product_data.org_id = item.org_id
     AND product_data.product_name = item.product_name
    WHERE item.org_id = p_org_id;

    -- Record successful provisioning.
    INSERT INTO public.sales_provisioning (org_id)
    VALUES (p_org_id);
END;
$function$;

-- Only the restricted application role may execute this function.
REVOKE ALL ON FUNCTION public.provision_company_sales_data(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.provision_company_sales_data(TEXT) TO learn_mcp_app;
