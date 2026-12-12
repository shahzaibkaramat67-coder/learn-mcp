import { neon } from "@neondatabase/serverless";

for (const key of ["DATABASE_URL", "ADMIN_DATABASE_URL"]) {
    const sql = neon(process.env[key]);
    const rows = await sql.query(`
        SELECT
            current_user AS connected_role,
            rolbypassrls,
            rolsuper
        FROM pg_roles
        WHERE rolname = current_user
    `);

    console.log(key + ":");
    console.table(rows);
}
