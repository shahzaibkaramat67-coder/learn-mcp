import { neon } from "@neondatabase/serverless";
import { readFile } from "node:fs/promises";

const sql = neon(process.env.DATABASE_URL);
const query = await readFile("./inspect-policies.sql", "utf8");
const rows = await sql.query(query);

console.table(rows);

const failed = rows.filter(
  (row) =>
    row.policyname !== "tenant_isolation" ||
    !String(row.qual).includes("app.current_org_id") ||
    !String(row.with_check).includes("app.current_org_id")
);

console.log(`Policies found: ${rows.length}`);
console.log(`Policies needing review: ${failed.length}`);
