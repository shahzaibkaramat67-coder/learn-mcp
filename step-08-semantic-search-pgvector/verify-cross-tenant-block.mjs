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
      SELECT COUNT(*)::INTEGER AS beta_rows_visible_to_alpha
      FROM staging.flat_sales
      WHERE org_id = 'test-company-beta'
    `;
  });

  console.table(result);

  if (result[0].beta_rows_visible_to_alpha !== 0) {
    throw new Error("FAIL: Alpha can access Beta's records.");
  }

  console.log("PASS: Alpha cannot access Beta's records.");
} finally {
  await sql.end();
}
