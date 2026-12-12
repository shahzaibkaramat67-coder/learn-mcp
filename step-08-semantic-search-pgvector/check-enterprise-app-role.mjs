import { neon } from "@neondatabase/serverless";

const connectionString = process.env.ENTERPRISE_ADMIN_DATABASE_URL;

if (!connectionString) {
  throw new Error("ENTERPRISE_ADMIN_DATABASE_URL is missing.");
}

const sql = neon(connectionString);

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

if (rows.length === 0) {
  console.log("The enterprise application role does not exist yet.");
} else {
  console.log("The enterprise application role already exists.");
}
