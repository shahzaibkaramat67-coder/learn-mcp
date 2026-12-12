import { neon } from "@neondatabase/serverless";
import { readFile } from "node:fs/promises";

const sql = neon(process.env.ADMIN_DATABASE_URL);
const query = await readFile("./inspect-app-permissions.sql", "utf8");
const rows = await sql.query(query);

console.table(rows);
