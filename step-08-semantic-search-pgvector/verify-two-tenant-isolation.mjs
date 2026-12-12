import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  prepare: false,
});

const companies = [
  "test-company-alpha",
  "test-company-beta",
];

try {
  for (const orgId of companies) {
    await sql`
      SELECT public.provision_company_sales_data(${orgId})
    `;
  }

  for (const orgId of companies) {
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

    console.log(`Tenant: ${orgId}`);
    console.table(result);
  }
} finally {
  await sql.end();
}
