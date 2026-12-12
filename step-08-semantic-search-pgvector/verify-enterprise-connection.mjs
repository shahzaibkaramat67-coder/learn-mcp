import postgres from "postgres";

for (const [label, variable] of [
  ["Enterprise pooled", "ENTERPRISE_DATABASE_URL"],
  ["Enterprise direct", "ENTERPRISE_ADMIN_DATABASE_URL"],
]) {
  const connectionString = process.env[variable];

  if (!connectionString) {
    throw new Error(`${variable} is missing.`);
  }

  const sql = postgres(connectionString, {
    max: 1,
    prepare: false,
  });

  try {
    const rows = await sql`
      SELECT
        current_database() AS database_name,
        current_user AS connected_role
    `;

    console.log(label);
    console.table(rows);
  } finally {
    await sql.end();
  }
}
