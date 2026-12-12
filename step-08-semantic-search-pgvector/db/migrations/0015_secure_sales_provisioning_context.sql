ALTER FUNCTION public.provision_company_sales_data(TEXT)
RENAME TO provision_company_sales_data_unchecked;

REVOKE ALL ON FUNCTION public.provision_company_sales_data_unchecked(TEXT)
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.provision_company_sales_data_unchecked(TEXT)
FROM learn_mcp_app;

CREATE OR REPLACE FUNCTION public.provision_company_sales_data(
    p_org_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
    transaction_org_id TEXT;
BEGIN
    IF p_org_id IS NULL
       OR pg_catalog.BTRIM(p_org_id) = ''
       OR p_org_id = 'demo-org' THEN
        RAISE EXCEPTION 'A valid company organization ID is required.';
    END IF;

    transaction_org_id :=
        pg_catalog.current_setting('app.current_org_id', true);

    IF transaction_org_id IS NULL
       OR pg_catalog.BTRIM(transaction_org_id) = ''
       OR transaction_org_id IS DISTINCT FROM p_org_id THEN
        RAISE EXCEPTION 'Company sales provisioning tenant context mismatch.';
    END IF;

    PERFORM public.provision_company_sales_data_unchecked(p_org_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.provision_company_sales_data(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.provision_company_sales_data(TEXT)
TO learn_mcp_app;
