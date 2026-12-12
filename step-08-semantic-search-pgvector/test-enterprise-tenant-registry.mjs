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
  const result = await sql`
    SELECT
      org_id,
      tier,
      database_binding_name
    FROM public.tenants
    ORDER BY org_id;
  `;

  console.table(result);
} finally {
  await sql.end();
}
