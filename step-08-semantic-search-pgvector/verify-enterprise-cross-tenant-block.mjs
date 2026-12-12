import postgres from "postgres";

const connectionString = process.env.ENTERPRISE_DATABASE_URL;

if (!connectionString) {
  throw new Error("ENTERPRISE_DATABASE_URL is missing.");
}

const sql = postgres(connectionString, {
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

  console.log("PASS: Enterprise Alpha cannot access Beta's records.");
} finally {
  await sql.end();
}
