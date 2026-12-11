CREATE TABLE IF NOT EXISTS public.tenants (
    org_id TEXT PRIMARY KEY,
    tier TEXT NOT NULL DEFAULT 'shared'
        CHECK (tier IN ('shared', 'enterprise')),
    database_binding_name TEXT NOT NULL DEFAULT 'HYPERDRIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT tenants_binding_matches_tier CHECK (
        (tier = 'shared' AND database_binding_name = 'HYPERDRIVE')
        OR
        (tier = 'enterprise' AND database_binding_name <> 'HYPERDRIVE')
    )
);

-- The application may read routing metadata but cannot modify it.
GRANT SELECT ON public.tenants TO learn_mcp_app;
