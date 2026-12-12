SELECT
  table_schema,
  table_name,
  privilege_type,
  grantee
FROM information_schema.role_table_grants
WHERE grantee = 'learn_mcp_app'
ORDER BY table_schema, table_name, privilege_type;
