import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  prepare: false,
});

try {
  const rows = await sql`
    SELECT COUNT(*)::INTEGER AS visible_rows
    FROM staging.flat_sales
  `;

  console.log("Rows visible without tenant context:", rows[0].visible_rows);
} finally {
  await sql.end();
}
