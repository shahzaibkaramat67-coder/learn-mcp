CREATE TABLE IF NOT EXISTS public.company_settings (
    org_id TEXT PRIMARY KEY,
    currency VARCHAR(3) NOT NULL DEFAULT 'USD'
        CHECK (currency ~ '^[A-Z]{3}$'),
    fiscal_year_start_month SMALLINT NOT NULL DEFAULT 1
        CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
    sales_threshold NUMERIC(14, 2) NOT NULL DEFAULT 0
        CHECK (sales_threshold >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings FORCE ROW LEVEL SECURITY;

CREATE POLICY company_settings_tenant_isolation
ON public.company_settings
USING (
    org_id = current_setting('app.current_org_id', true)
)
WITH CHECK (
    org_id = current_setting('app.current_org_id', true)
);

GRANT SELECT ON public.company_settings TO learn_mcp_app;

CREATE OR REPLACE FUNCTION public.update_company_settings(
    p_org_id TEXT,
    p_currency VARCHAR(3),
    p_fiscal_year_start_month SMALLINT,
    p_sales_threshold NUMERIC(14, 2)
)
RETURNS public.company_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
    updated_settings public.company_settings;
BEGIN
    IF p_org_id IS NULL
       OR pg_catalog.BTRIM(p_org_id) = ''
       OR p_org_id = 'demo-org' THEN
        RAISE EXCEPTION 'A valid company organization ID is required.';
    END IF;

    IF pg_catalog.current_setting('app.current_org_id', true)
       IS DISTINCT FROM p_org_id THEN
        RAISE EXCEPTION 'Company settings tenant context mismatch.';
    END IF;

    IF p_currency IS NULL
       OR p_currency !~ '^[A-Z]{3}$' THEN
        RAISE EXCEPTION 'Currency must be a three-letter uppercase code.';
    END IF;

    IF p_fiscal_year_start_month IS NULL
       OR p_fiscal_year_start_month NOT BETWEEN 1 AND 12 THEN
        RAISE EXCEPTION 'Fiscal year start month must be between 1 and 12.';
    END IF;

    IF p_sales_threshold IS NULL OR p_sales_threshold < 0 THEN
        RAISE EXCEPTION 'Sales threshold cannot be negative.';
    END IF;

    INSERT INTO public.company_settings (
        org_id,
        currency,
        fiscal_year_start_month,
        sales_threshold
    )
    VALUES (
        p_org_id,
        p_currency,
        p_fiscal_year_start_month,
        p_sales_threshold
    )
    ON CONFLICT (org_id)
    DO UPDATE SET
        currency = EXCLUDED.currency,
        fiscal_year_start_month = EXCLUDED.fiscal_year_start_month,
        sales_threshold = EXCLUDED.sales_threshold,
        updated_at = NOW()
    RETURNING * INTO updated_settings;

    RETURN updated_settings;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_company_settings(
    TEXT, VARCHAR, SMALLINT, NUMERIC
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.update_company_settings(
    TEXT, VARCHAR, SMALLINT, NUMERIC
) TO learn_mcp_app;
