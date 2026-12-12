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

const orgId = "CBjNZhTKNqXT59GR7pQIxXDUBwMHAOBN";

try {
  const result = await sql.begin(async (tx) => {
    await tx`SET TRANSACTION READ ONLY`;

    const database = await tx`
      SELECT current_database() AS database,
             current_user AS database_user
    `;

    const tenant = await tx`
      SELECT org_id, tier, database_binding_name
      FROM public.tenants
      WHERE org_id = ${orgId}
    `;

    const orders = await tx`
      SELECT count(*)::int AS records
      FROM public.orders
      WHERE org_id = ${orgId}
    `;

    return { database, tenant, orders };
  });

  console.dir(result, { depth: null });
} finally {
  await sql.end();
}
