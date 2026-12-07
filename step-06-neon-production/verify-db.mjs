import postgres from "postgres";
import fs from "node:fs";

const content = fs.readFileSync(".dev.vars", "utf8");
const match = content.match(/^DATABASE_URL=(.*)$/m);

if (!match) {
  throw new Error("DATABASE_URL not found in .dev.vars");
}

const sql = postgres(match[1].trim());

try {
  const result = await sql`
    SELECT
      current_database() AS database,
      current_user AS role,
      current_schema() AS schema
  `;

  console.table(result);

  const tables = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `;

  console.log("Database tables:");
  console.table(tables);
} finally {
  await sql.end();
}
