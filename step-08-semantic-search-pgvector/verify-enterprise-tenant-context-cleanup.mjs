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
  await sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', 'test-company-alpha', true)
    `;

    const rows = await tx`
      SELECT COUNT(*)::INTEGER AS alpha_rows
      FROM staging.flat_sales
    `;

    console.log("Rows visible inside Alpha transaction:");
    console.table(rows);

    if (rows[0].alpha_rows !== 12) {
      throw new Error("Expected 12 Alpha rows inside the transaction.");
    }
  });

  const afterTransaction = await sql`
    SELECT
      current_setting('app.current_org_id', true) AS tenant_context,
      COUNT(*)::INTEGER AS visible_rows
    FROM staging.flat_sales
  `;

  console.log("State after transaction:");
  console.table(afterTransaction);

  const context = afterTransaction[0].tenant_context;

  if (
    (context !== null && context !== "") ||
    afterTransaction[0].visible_rows !== 0
  ) {
    throw new Error("Tenant context leaked after transaction.");
  }

  console.log("PASS: Enterprise tenant context is cleared after transaction.");
} finally {
  await sql.end();
}
