import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);
const rows = await sql`SELECT current_user, current_database()`;

console.log(rows);
