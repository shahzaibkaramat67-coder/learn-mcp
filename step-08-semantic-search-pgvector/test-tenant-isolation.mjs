import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  prepare: false,
  readOnly: true,
});

const orgId = "CBjNZhTKNqXT59GR7pQIxXDUBwMHAOBN";
const otherOrgId = "step07-isolation-test-other-tenant";

try {
  const result = await sql.begin(async (tx) => {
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
      SELECT set_config('app.current_org_id', ${otherOrgId}, true)
    `;

    const otherTenant = await tx`
      SELECT count(*)::int AS visible_rows
      FROM public.orders
    `;

    return {
      noContext: noContext[0].visible_rows,
      correctTenant: correctTenant[0].visible_rows,
      otherTenant: otherTenant[0].visible_rows,
    };
  });

  console.log("READ-ONLY TENANT ISOLATION TEST:");
  console.log(result);
} finally {
  await sql.end();
}
