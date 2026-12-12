-- Step 08: Semantic search with pgvector.
-- All policy data is isolated by organization ID.

CREATE EXTENSION IF NOT EXISTS vector;

-- Store each company's policy documents.
CREATE TABLE public.policy_documents (
    org_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    title TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (org_id, document_id),
    CHECK (BTRIM(title) <> '')
);

-- Store individual policy passages and their 1024-dimensional embeddings.
CREATE TABLE public.policy_passages (
    org_id TEXT NOT NULL,
    document_id TEXT NOT NULL,
    line INTEGER NOT NULL CHECK (line > 0),
    content TEXT NOT NULL,
    embedding vector(1024) NOT NULL,
    PRIMARY KEY (org_id, document_id, line),
    FOREIGN KEY (org_id, document_id)
        REFERENCES public.policy_documents (org_id, document_id)
        ON DELETE CASCADE,
    CHECK (BTRIM(content) <> '')
);

-- Add product descriptions and their embeddings.
ALTER TABLE public.products
    ADD COLUMN description TEXT;

ALTER TABLE public.products
    ADD COLUMN description_embedding vector(1024);

-- Enable and force tenant isolation.
ALTER TABLE public.policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_documents FORCE ROW LEVEL SECURITY;

CREATE POLICY policy_documents_tenant_isolation
ON public.policy_documents
FOR ALL
USING (
    org_id = current_setting('app.current_org_id', true)
)
WITH CHECK (
    org_id = current_setting('app.current_org_id', true)
);

ALTER TABLE public.policy_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_passages FORCE ROW LEVEL SECURITY;

CREATE POLICY policy_passages_tenant_isolation
ON public.policy_passages
FOR ALL
USING (
    org_id = current_setting('app.current_org_id', true)
)
WITH CHECK (
    org_id = current_setting('app.current_org_id', true)
);

-- The application can retrieve policy data, but cannot write directly.
REVOKE ALL ON TABLE public.policy_documents FROM PUBLIC;
REVOKE ALL ON TABLE public.policy_passages FROM PUBLIC;

REVOKE ALL ON TABLE public.policy_documents FROM learn_mcp_app;
REVOKE ALL ON TABLE public.policy_passages FROM learn_mcp_app;

GRANT SELECT ON TABLE public.policy_documents TO learn_mcp_app;
GRANT SELECT ON TABLE public.policy_passages TO learn_mcp_app;

-- Tenant lookup index and approximate nearest-neighbor indexes.
CREATE INDEX policy_passages_org_id_idx
ON public.policy_passages (org_id);

CREATE INDEX policy_passages_embedding_hnsw_idx
ON public.policy_passages
USING hnsw (embedding vector_cosine_ops);

CREATE INDEX products_description_embedding_hnsw_idx
ON public.products
USING hnsw (description_embedding vector_cosine_ops);

-- Controlled insertion function.
-- The application must also verify identity.role = 'admin'.
-- The database independently verifies the transaction tenant context.
CREATE OR REPLACE FUNCTION public.add_policy_document(
    p_org_id TEXT,
    p_document_id TEXT,
    p_title TEXT,
    p_passages JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
    transaction_org_id TEXT;
    inserted_count INTEGER;
BEGIN
    IF p_org_id IS NULL
       OR pg_catalog.btrim(p_org_id) = ''
       OR p_document_id IS NULL
       OR pg_catalog.btrim(p_document_id) = ''
       OR p_title IS NULL
       OR pg_catalog.btrim(p_title) = '' THEN
        RAISE EXCEPTION 'Valid organization, document ID, and title are required.';
    END IF;

    transaction_org_id :=
        pg_catalog.current_setting('app.current_org_id', true);

    IF transaction_org_id IS NULL
       OR pg_catalog.btrim(transaction_org_id) = ''
       OR transaction_org_id IS DISTINCT FROM p_org_id THEN
        RAISE EXCEPTION 'Policy document tenant context mismatch.';
    END IF;

    IF p_passages IS NULL
       OR pg_catalog.jsonb_typeof(p_passages) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Policy passages must be a JSON array.';
    END IF;

    IF pg_catalog.jsonb_array_length(p_passages) = 0 THEN
        RAISE EXCEPTION 'At least one policy passage is required.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_to_recordset(p_passages)
            AS passage(line INTEGER, content TEXT, embedding TEXT)
        WHERE passage.line IS NULL
           OR passage.line <= 0
           OR passage.content IS NULL
           OR pg_catalog.btrim(passage.content) = ''
           OR passage.embedding IS NULL
    ) THEN
        RAISE EXCEPTION 'Every passage requires a positive line, content, and embedding.';
    END IF;

    INSERT INTO public.policy_documents (
        org_id,
        document_id,
        title
    )
    VALUES (
        p_org_id,
        p_document_id,
        p_title
    );

    INSERT INTO public.policy_passages (
        org_id,
        document_id,
        line,
        content,
        embedding
    )
    SELECT
        p_org_id,
        p_document_id,
        passage.line,
        passage.content,
        passage.embedding::public.vector(1024)
    FROM pg_catalog.jsonb_to_recordset(p_passages)
        AS passage(line INTEGER, content TEXT, embedding TEXT);

    GET DIAGNOSTICS inserted_count = ROW_COUNT;

    RETURN inserted_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.add_policy_document(TEXT, TEXT, TEXT, JSONB)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.add_policy_document(TEXT, TEXT, TEXT, JSONB)
TO learn_mcp_app;
