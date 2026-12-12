import { neon } from "@neondatabase/serverless";

for (const [name, connectionString] of [
  ["shared", process.env.ADMIN_DATABASE_URL],
  ["enterprise", process.env.ENTERPRISE_ADMIN_DATABASE_URL],
]) {
  if (!connectionString) throw new Error(`${name} admin connection is missing`);
  const sql = neon(connectionString);
  const rows = await sql.query(`
    SELECT current_user AS migration_role,
           session_user AS session_role,
           pg_has_role(current_user, 'neondb_owner', 'MEMBER') AS member_of_neondb_owner
  `);
  console.log(name);
  console.table(rows);
}
