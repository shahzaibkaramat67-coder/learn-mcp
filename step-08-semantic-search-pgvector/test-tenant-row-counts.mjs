import postgres from "postgres";

const sql = postgres(process.env.ADMIN_DATABASE_URL, {
  max: 1,
  prepare: false,
  readOnly: true,
});

const orgId = "CBjNZhTKNqXT59GR7pQIxXDUBwMHAOBN";

try {
  const result = await sql.begin(async (tx) => {
    const database = await tx`
      SELECT current_database() AS database,
             current_user AS database_user
    `;

    const tenant = await tx`
      SELECT org_id, tier, database_binding_name
      FROM public.tenants
      WHERE org_id = ${orgId}
    `;

    const provisioning = await tx`
      SELECT count(*)::int AS records
      FROM public.sales_provisioning
      WHERE org_id = ${orgId}
    `;

    const orders = await tx`
      SELECT count(*)::int AS records
      FROM public.orders
      WHERE org_id = ${orgId}
    `;

    const flatSales = await tx`
      SELECT count(*)::int AS records
      FROM staging.flat_sales
      WHERE org_id = ${orgId}
    `;

    return { database, tenant, provisioning, orders, flatSales };
  });

  console.dir(result, { depth: null });
} finally {
  await sql.end();
}
