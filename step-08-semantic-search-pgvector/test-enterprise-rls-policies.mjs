import postgres from "postgres";
import { readFile } from "node:fs/promises";

const config = JSON.parse(
  await readFile("./wrangler.local.jsonc", "utf8")
);

const connectionString = config.hyperdrive.find(
  (item) => item.binding === "HYPERDRIVE_ENTERPRISE"
).localConnectionString;

const sql = postgres(connectionString, {
  max: 1,
  prepare: false,
});

try {
  const policies = await sql`
    SELECT
      schemaname,
      tablename,
      policyname,
      roles,
      cmd,
      qual,
      with_check
    FROM pg_policies
    WHERE schemaname IN ('public', 'staging')
    ORDER BY schemaname, tablename, policyname
  `;

  console.table(policies);
} finally {
  await sql.end();
}
