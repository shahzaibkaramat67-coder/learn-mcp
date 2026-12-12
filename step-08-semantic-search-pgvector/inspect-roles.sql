SELECT
    rolname,
    rolsuper,
    rolbypassrls,
    rolcreatedb,
    rolcreaterole
FROM pg_roles
WHERE rolcanlogin = true
ORDER BY rolname;
