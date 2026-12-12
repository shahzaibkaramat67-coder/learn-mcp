import postgres from "postgres";
import { readFile } from "node:fs/promises";

const config = JSON.parse(
  await readFile("./wrangler.local.jsonc", "utf8")
);

const connectionString = config.hyperdrive.find(
  (item) => item.binding === "HYPERDRIVE"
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

    const noContext = await tx`
      SELECT count(*)::int AS visible_rows
      FROM public.orders
    `;

    await tx`
      SELECT set_config('app.current_org_id', ${orgId}, true)
    `;

    const correctTenant = await tx`
      SELECT count(*)::int AS visible_rows
      FROM public.orders
    `;

    await tx`
      SELECT set_config(
        'app.current_org_id',
        'step07-isolation-test-other-tenant',
        true
      )
    `;

    const otherTenant = await tx`
      SELECT count(*)::int AS visible_rows
      FROM public.orders
    `;

    return {
      database,
      tenant,
      noContext: noContext[0].visible_rows,
      correctTenant: correctTenant[0].visible_rows,
      otherTenant: otherTenant[0].visible_rows,
    };
  });

  console.dir(result, { depth: null });
} finally {
  await sql.end();
}
