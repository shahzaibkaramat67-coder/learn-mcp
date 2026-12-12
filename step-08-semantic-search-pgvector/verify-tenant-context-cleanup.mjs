import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  prepare: false,
});

try {
  const alpha = await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', 'test-company-alpha', true)
    `;

    return await tx`
      SELECT COUNT(*)::INTEGER AS visible_rows
      FROM staging.flat_sales
    `;
  });

  const nextTransaction = await sql.begin(async (tx) => {
    return await tx`
      SELECT
        current_setting('app.current_org_id', true) AS tenant_context,
        COUNT(*)::INTEGER AS visible_rows
      FROM staging.flat_sales
    `;
  });

  console.log("Alpha transaction:");
  console.table(alpha);

  console.log("Following transaction:");
  console.table(nextTransaction);

  if (
    (nextTransaction[0].tenant_context !== null && nextTransaction[0].tenant_context !== "") ||
    nextTransaction[0].visible_rows !== 0
  ) {
    throw new Error("FAIL: Tenant context leaked into the next transaction.");
  }

  console.log("PASS: Tenant context is cleared after the transaction.");
} finally {
  await sql.end();
}
