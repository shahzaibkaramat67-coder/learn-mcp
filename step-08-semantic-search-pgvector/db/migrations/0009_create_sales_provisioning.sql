CREATE TABLE IF NOT EXISTS public.sales_provisioning (
    org_id TEXT PRIMARY KEY,
    provisioned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);