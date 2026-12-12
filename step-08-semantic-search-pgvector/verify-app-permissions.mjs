import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);

const rows = await sql.query(`
  SELECT table_schema, table_name, privilege_type
  FROM information_schema.role_table_grants
  WHERE grantee = 'learn_mcp_app'
  ORDER BY table_schema, table_name, privilege_type
`);

console.table(rows);
console.log("Total grants:", rows.length);
