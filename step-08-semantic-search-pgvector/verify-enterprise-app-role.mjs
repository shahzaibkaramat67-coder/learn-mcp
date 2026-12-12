import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ENTERPRISE_ADMIN_DATABASE_URL);

const rows = await sql.query(`
  SELECT
    rolname,
    rolsuper,
    rolcreatedb,
    rolcreaterole,
    rolbypassrls
  FROM pg_roles
  WHERE rolname = 'learn_mcp_app'
`);

console.table(rows);

const role = rows[0];

if (
  !role ||
  role.rolsuper ||
  role.rolcreatedb ||
  role.rolcreaterole ||
  role.rolbypassrls
) {
  throw new Error("Enterprise application role security check failed.");
}

console.log("PASS: Enterprise application role has restricted privileges.");
