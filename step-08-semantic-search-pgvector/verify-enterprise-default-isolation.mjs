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
  const rows = await sql`
    SELECT COUNT(*)::INTEGER AS visible_rows
    FROM staging.flat_sales
  `;

  console.table(rows);

  if (rows[0].visible_rows !== 0) {
    throw new Error(
      "FAIL: Sales records are visible without tenant context."
    );
  }

  console.log(
    "PASS: Enterprise database returns zero rows without tenant context."
  );
} finally {
  await sql.end();
}
