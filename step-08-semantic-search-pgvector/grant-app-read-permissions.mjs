import { neon } from "@neondatabase/serverless";
import { readFile } from "node:fs/promises";

const sql = neon(process.env.ADMIN_DATABASE_URL);
const file = await readFile("./grant-app-read-permissions.sql", "utf8");

const statements = file
  .split(";")
  .map((statement) => statement.trim())
  .filter(Boolean);

for (const statement of statements) {
  await sql.query(statement);
}

console.log("Read-only sales table permissions granted.");
