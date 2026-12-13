CREATE OR REPLACE FUNCTION public.register_shared_tenant(
  p_org_id TEXT
)
RETURNS TABLE (
  tier TEXT,
  registered BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  existing_tier TEXT;
BEGIN
  IF p_org_id IS NULL OR btrim(p_org_id) = '' THEN
    RAISE EXCEPTION 'A valid organization ID is required';
  END IF;

  INSERT INTO public.tenants (
    org_id,
    tier,
    database_binding_name
  )
  VALUES (
    p_org_id,
    'shared',
    'HYPERDRIVE'
  )
  ON CONFLICT (org_id) DO NOTHING;

  IF FOUND THEN
    RETURN QUERY SELECT 'shared'::TEXT, TRUE;
    RETURN;
  END IF;

  SELECT public.tenants.tier
  INTO existing_tier
  FROM public.tenants
  WHERE public.tenants.org_id = p_org_id;

  IF existing_tier IS NULL THEN
    RAISE EXCEPTION 'Tenant registration failed';
  END IF;

  RETURN QUERY SELECT existing_tier, FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.register_shared_tenant(text) FROM PUBLIC;
REVOKE INSERT, UPDATE, DELETE ON public.tenants FROM learn_mcp_app;
GRANT SELECT ON public.tenants TO learn_mcp_app;
GRANT EXECUTE ON FUNCTION public.register_shared_tenant(text) TO learn_mcp_app;

-- MANUAL OWNER VERIFICATION REQUIRED:
-- The function owner is the role that executes this migration. Verify it is a
-- trusted migration/admin role by running:
-- SELECT proname, pg_get_userbyid(proowner) AS function_owner
-- FROM pg_proc
-- WHERE oid = 'public.register_shared_tenant(text)'::regprocedure;
-- Confirm learn_mcp_app is not the owner and has no direct tenant writes:
-- has_table_privilege('learn_mcp_app', 'public.tenants', 'INSERT'),
-- has_table_privilege('learn_mcp_app', 'public.tenants', 'UPDATE'), and
-- has_table_privilege('learn_mcp_app', 'public.tenants', 'DELETE') are false.
