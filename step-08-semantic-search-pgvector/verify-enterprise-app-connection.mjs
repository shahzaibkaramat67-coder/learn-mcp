import { neon } from "@neondatabase/serverless";

const baseUrl = process.env.ENTERPRISE_DATABASE_URL;
const password = process.env.APP_DB_PASSWORD;

if (!baseUrl || !password) {
  throw new Error("Enterprise URL or application password is missing.");
}

const appUrl = new URL(baseUrl);
appUrl.username = "learn_mcp_app";
appUrl.password = password;

const sql = neon(appUrl.toString());

const rows = await sql.query(`
  SELECT
    current_database() AS database_name,
    current_user AS connected_role
`);

console.table(rows);

if (
  rows[0].connected_role !== "learn_mcp_app" ||
  rows[0].database_name !== "neondb"
) {
  throw new Error("Enterprise application connection verification failed.");
}

console.log("PASS: Restricted enterprise application connection works.");
