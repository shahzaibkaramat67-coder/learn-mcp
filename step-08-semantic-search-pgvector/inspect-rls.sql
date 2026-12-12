SELECT
    n.nspname AS schemaname,
    c.relname AS tablename,
    c.relrowsecurity AS rowsecurity,
    c.relforcerowsecurity AS forcerowsecurity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('public', 'staging')
  AND c.relkind = 'r'
  AND c.relname <> 'schema_migrations'
ORDER BY n.nspname, c.relname;