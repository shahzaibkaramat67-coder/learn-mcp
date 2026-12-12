import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ENTERPRISE_ADMIN_DATABASE_URL);
const rows = await sql`SELECT current_user, current_database()`;

console.log(rows);
