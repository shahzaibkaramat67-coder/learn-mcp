import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  prepare: false,
});

const orgId = "test-company-alpha";

try {
  // Provision sample sales data for this test company.
  await sql`
    SELECT public.provision_company_sales_data(${orgId})
  `;

  // Set the tenant context and check visible records.
  const result = await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', ${orgId}, true)
    `;

    return await tx`
      SELECT
        COUNT(*)::INTEGER AS visible_rows,
        COUNT(DISTINCT org_id)::INTEGER AS visible_companies,
        MIN(org_id) AS visible_org_id
      FROM staging.flat_sales
    `;
  });

  console.table(result);
} finally {
  await sql.end();
}
