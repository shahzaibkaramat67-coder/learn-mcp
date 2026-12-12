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
      count(*)::int AS total_orders,
      count(DISTINCT org_id)::int AS tenant_count
    FROM public.orders
  `;

  console.log(result);
} finally {
  await sql.end();
}
