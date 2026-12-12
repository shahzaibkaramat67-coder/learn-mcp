-- Step 08: atomic policy replacement and controlled product embedding updates.
-- The application role receives function execution, not direct table write access.

-- Replace a policy document and all its passages atomically.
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
           OR pg_catalog.btrim(passage.embedding) = ''
    ) THEN
        RAISE EXCEPTION 'Every passage requires a positive line, content, and embedding.';
    END IF;

    -- Delete the old version inside this transaction.
    -- Any subsequent error rolls this deletion back.
    DELETE FROM public.policy_documents
    WHERE org_id = p_org_id
      AND document_id = p_document_id;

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


-- Update product descriptions and embeddings through a controlled function.
CREATE OR REPLACE FUNCTION public.update_product_embeddings(
    p_org_id TEXT,
    p_products JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
    transaction_org_id TEXT;
    expected_count INTEGER;
    distinct_count INTEGER;
    updated_count INTEGER;
BEGIN
    IF p_org_id IS NULL OR pg_catalog.btrim(p_org_id) = '' THEN
        RAISE EXCEPTION 'A valid organization ID is required.';
    END IF;

    transaction_org_id :=
        pg_catalog.current_setting('app.current_org_id', true);

    IF transaction_org_id IS NULL
       OR pg_catalog.btrim(transaction_org_id) = ''
       OR transaction_org_id IS DISTINCT FROM p_org_id THEN
        RAISE EXCEPTION 'Product embedding tenant context mismatch.';
    END IF;

    IF p_products IS NULL
       OR pg_catalog.jsonb_typeof(p_products) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Products must be supplied as a JSON array.';
    END IF;

    expected_count := pg_catalog.jsonb_array_length(p_products);

    IF expected_count = 0 THEN
        RAISE EXCEPTION 'At least one product is required.';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_to_recordset(p_products)
            AS item(product_id TEXT, description TEXT, embedding TEXT)
        WHERE item.product_id IS NULL
           OR pg_catalog.btrim(item.product_id) = ''
           OR item.description IS NULL
           OR pg_catalog.btrim(item.description) = ''
           OR item.embedding IS NULL
           OR pg_catalog.btrim(item.embedding) = ''
    ) THEN
        RAISE EXCEPTION 'Every product requires an ID, description, and embedding.';
    END IF;

    SELECT COUNT(DISTINCT item.product_id)
    INTO distinct_count
    FROM pg_catalog.jsonb_to_recordset(p_products)
        AS item(product_id TEXT, description TEXT, embedding TEXT);

    IF distinct_count <> expected_count THEN
        RAISE EXCEPTION 'Duplicate product IDs are not allowed.';
    END IF;

    UPDATE public.products AS product
    SET
        description = item.description,
        description_embedding = item.embedding::public.vector(1024)
    FROM pg_catalog.jsonb_to_recordset(p_products)
        AS item(product_id TEXT, description TEXT, embedding TEXT)
    WHERE product.org_id = p_org_id
      AND product.product_id = item.product_id;

    GET DIAGNOSTICS updated_count = ROW_COUNT;

    IF updated_count <> expected_count THEN
        RAISE EXCEPTION 'One or more products do not belong to the requested organization.';
    END IF;

    RETURN updated_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_product_embeddings(TEXT, JSONB)
FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.update_product_embeddings(TEXT, JSONB)
TO learn_mcp_app;
