import postgres from "postgres";

const connectionString = process.env.ENTERPRISE_DATABASE_URL;

if (!connectionString) {
  throw new Error("ENTERPRISE_DATABASE_URL is missing.");
}

const sql = postgres(connectionString, {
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

    console.log(`Enterprise tenant: ${orgId}`);
    console.table(result);

    if (
      result[0].visible_rows === 0 ||
      result[0].visible_companies !== 1 ||
      result[0].visible_org_id !== orgId
    ) {
      throw new Error(`Tenant isolation failed for ${orgId}.`);
    }
  }

  console.log("PASS: Enterprise tenants can only see their own records.");
} finally {
  await sql.end();
}
