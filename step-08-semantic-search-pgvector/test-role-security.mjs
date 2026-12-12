import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);

const roles = await sql`
  SELECT rolname, rolsuper, rolbypassrls
  FROM pg_roles
  WHERE rolname IN ('learn_mcp_app', 'neondb_owner')
  ORDER BY rolname
`;

console.log("ROLE SECURITY:");
console.log(roles);
