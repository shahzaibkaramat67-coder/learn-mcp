-- Step 09: safely support order submission from the authenticated MCP App.
-- Apply this only to the isolated Step 09 Neon branch.

CREATE TABLE IF NOT EXISTS public.order_request_idempotency (
    org_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    order_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, idempotency_key),
    UNIQUE (org_id, order_id),
    FOREIGN KEY (org_id, order_id)
        REFERENCES public.orders (org_id, order_id)
);

ALTER TABLE public.order_request_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_request_idempotency FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON public.order_request_idempotency;
CREATE POLICY tenant_isolation ON public.order_request_idempotency
    USING (org_id = current_setting('app.current_org_id', true))
    WITH CHECK (org_id = current_setting('app.current_org_id', true));

CREATE OR REPLACE FUNCTION public.create_company_order(
    p_org_id TEXT,
    p_customer_id TEXT,
    p_items JSONB,
    p_idempotency_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
    v_existing_order_id TEXT;
    v_order_id TEXT;
    v_item JSONB;
    v_product_id TEXT;
    v_quantity INTEGER;
    v_unit_price NUMERIC(12, 2);
    v_total NUMERIC(14, 2) := 0;
    v_line_number INTEGER := 0;
    v_order_date DATE := CURRENT_DATE;
BEGIN
    IF pg_catalog.current_setting('app.current_org_id', true)
       IS DISTINCT FROM p_org_id THEN
        RAISE EXCEPTION 'Company order tenant context mismatch.';
    END IF;

    IF p_org_id IS NULL OR pg_catalog.btrim(p_org_id) = '' OR p_org_id = 'demo-org' THEN
        RAISE EXCEPTION 'A verified company organization is required.';
    END IF;

    IF p_idempotency_key IS NULL OR pg_catalog.length(p_idempotency_key) < 8
       OR pg_catalog.length(p_idempotency_key) > 128 THEN
        RAISE EXCEPTION 'A valid idempotency key is required.';
    END IF;

    PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtext(p_org_id || ':' || p_idempotency_key)::BIGINT
    );

    SELECT order_id
      INTO v_existing_order_id
      FROM public.order_request_idempotency
     WHERE org_id = p_org_id
       AND idempotency_key = p_idempotency_key;

    IF v_existing_order_id IS NOT NULL THEN
        SELECT o.order_date, COALESCE(SUM(oi.quantity * oi.unit_price), 0)::NUMERIC(14, 2)
          INTO v_order_date, v_total
          FROM public.orders AS o
          LEFT JOIN public.order_items AS oi
            ON oi.org_id = o.org_id AND oi.order_id = o.order_id
         WHERE o.org_id = p_org_id AND o.order_id = v_existing_order_id
         GROUP BY o.order_date;

        RETURN pg_catalog.jsonb_build_object(
            'mode', 'created',
            'orderId', v_existing_order_id,
            'orderDate', v_order_date,
            'total', v_total::TEXT,
            'currency', 'USD',
            'alreadyCreated', TRUE
        );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.customers
         WHERE org_id = p_org_id AND customer_id = p_customer_id
    ) THEN
        RAISE EXCEPTION 'The selected customer does not belong to this company.';
    END IF;

    IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array'
       OR pg_catalog.jsonb_array_length(p_items) < 1
       OR pg_catalog.jsonb_array_length(p_items) > 20 THEN
        RAISE EXCEPTION 'An order must contain between 1 and 20 items.';
    END IF;

    v_order_id := 'ORD-' || pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '');

    INSERT INTO public.orders (org_id, order_id, customer_id, order_date)
    VALUES (p_org_id, v_order_id, p_customer_id, v_order_date);

    FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(p_items)
    LOOP
        v_product_id := v_item ->> 'productId';
        IF v_product_id IS NULL OR pg_catalog.btrim(v_product_id) = '' THEN
            RAISE EXCEPTION 'Every order item must include a product.';
        END IF;

        IF pg_catalog.jsonb_typeof(v_item -> 'quantity') <> 'number' THEN
            RAISE EXCEPTION 'Every order item must include a numeric quantity.';
        END IF;

        IF (v_item ->> 'quantity')::NUMERIC <> pg_catalog.trunc((v_item ->> 'quantity')::NUMERIC) THEN
            RAISE EXCEPTION 'Item quantity must be a whole number.';
        END IF;
        v_quantity := (v_item ->> 'quantity')::INTEGER;
        IF v_quantity < 1 OR v_quantity > 1000 THEN
            RAISE EXCEPTION 'Item quantity must be between 1 and 1000.';
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM public.products
             WHERE org_id = p_org_id AND product_id = v_product_id
        ) THEN
            RAISE EXCEPTION 'The selected product does not belong to this company.';
        END IF;

        -- Use the latest observed sale price; never accept a price from the widget.
        SELECT oi.unit_price
          INTO v_unit_price
          FROM public.order_items AS oi
          JOIN public.orders AS o
            ON o.org_id = oi.org_id AND o.order_id = oi.order_id
         WHERE oi.org_id = p_org_id
           AND oi.product_id = v_product_id
         ORDER BY o.order_date DESC, o.order_id DESC, oi.line_number DESC
         LIMIT 1;

        IF v_unit_price IS NULL THEN
            RAISE EXCEPTION 'No recorded sale price is available for the selected product.';
        END IF;
        v_line_number := v_line_number + 1;

        INSERT INTO public.order_items (
            org_id, order_id, line_number, product_id, quantity, unit_price
        ) VALUES (
            p_org_id, v_order_id, v_line_number, v_product_id, v_quantity, v_unit_price
        );

        v_total := v_total + (v_quantity * v_unit_price);
    END LOOP;

    INSERT INTO public.order_request_idempotency (
        org_id, idempotency_key, order_id
    ) VALUES (
        p_org_id, p_idempotency_key, v_order_id
    );

    RETURN pg_catalog.jsonb_build_object(
        'mode', 'created',
        'orderId', v_order_id,
        'orderDate', v_order_date,
        'total', v_total::TEXT,
        'currency', 'USD',
        'alreadyCreated', FALSE
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_company_order(TEXT, TEXT, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_company_order(TEXT, TEXT, JSONB, TEXT) TO learn_mcp_app;
