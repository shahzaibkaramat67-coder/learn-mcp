import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);

const policies = await sql`
  SELECT
    schemaname,
    tablename,
    policyname,
    roles,
    cmd,
    qual,
    with_check
  FROM pg_policies
  WHERE schemaname IN ('public', 'staging')
  ORDER BY schemaname, tablename, policyname
`;

console.log("ROW LEVEL SECURITY POLICIES:");
console.log(policies);
