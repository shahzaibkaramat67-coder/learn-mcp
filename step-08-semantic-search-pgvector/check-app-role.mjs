import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);

const rows = await sql.query(`
  SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolbypassrls
  FROM pg_roles
  WHERE rolname = 'learn_mcp_app'
`);

console.table(rows);
