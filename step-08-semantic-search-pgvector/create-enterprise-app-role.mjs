import { neon } from "@neondatabase/serverless";

const connectionString = process.env.ENTERPRISE_ADMIN_DATABASE_URL;
const password = process.env.APP_DB_PASSWORD;

if (!connectionString) {
  throw new Error("ENTERPRISE_ADMIN_DATABASE_URL is missing.");
}

if (!password) {
  throw new Error("APP_DB_PASSWORD is missing.");
}

const sql = neon(connectionString);

await sql.query(
  `
    CREATE ROLE learn_mcp_app
    WITH LOGIN
    PASSWORD $1
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOBYPASSRLS
  `.replace("PASSWORD $1", `PASSWORD '${password.replace(/'/g, "''")}'`)
);

console.log("Enterprise application role created successfully.");
