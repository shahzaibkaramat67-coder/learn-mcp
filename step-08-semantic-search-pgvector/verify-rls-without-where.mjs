import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  prepare: false,
});

try {
  const result = await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', 'test-company-alpha', true)
    `;

    return await tx`
      SELECT
        COUNT(*)::INTEGER AS visible_rows,
        COUNT(DISTINCT org_id)::INTEGER AS visible_companies,
        STRING_AGG(DISTINCT org_id, ', ') AS visible_orgs
      FROM staging.flat_sales
    `;
  });

  console.table(result);

  if (
    result[0].visible_companies !== 1 ||
    result[0].visible_orgs !== "test-company-alpha"
  ) {
    throw new Error("FAIL: Query without WHERE exposed another tenant.");
  }

  console.log("PASS: RLS protects queries without tenant WHERE clauses.");
} finally {
  await sql.end();
}
