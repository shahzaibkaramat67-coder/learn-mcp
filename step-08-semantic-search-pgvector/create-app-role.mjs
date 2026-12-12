import { neon } from "@neondatabase/serverless";

const password = process.env.APP_DB_PASSWORD;

if (!password) {
  throw new Error("APP_DB_PASSWORD is missing from .dev.vars");
}

const sql = neon(process.env.ADMIN_DATABASE_URL);

await sql.query(`
  CREATE ROLE learn_mcp_app
  WITH LOGIN
  PASSWORD '${password.replace(/'/g, "''")}'
  NOSUPERUSER
  NOCREATEDB
  NOCREATEROLE
  NOBYPASSRLS
`);

console.log("Restricted PostgreSQL role created successfully.");
