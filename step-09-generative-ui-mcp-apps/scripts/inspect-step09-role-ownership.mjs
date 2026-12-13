import { neon } from "@neondatabase/serverless";

for (const [label, url] of [
  ["SHARED", process.env.ADMIN_DATABASE_URL],
  ["ENTERPRISE", process.env.ENTERPRISE_ADMIN_DATABASE_URL],
]) {
  if (!url) throw new Error(`${label} connection string missing`);

  const sql = neon(url);

  console.log(`\n===== ${label}: ROLE MEMBERSHIPS =====`);

  const memberships = await sql.query(`
    SELECT
      parent.rolname AS granted_role,
      member.rolname AS member_role
    FROM pg_auth_members m
    JOIN pg_roles parent ON parent.oid = m.roleid
    JOIN pg_roles member ON member.oid = m.member
    WHERE member.rolname = 'learn_mcp_app'
  `);
  console.table(memberships);

  console.log(`\n===== ${label}: TABLE OWNERS =====`);

  const owners = await sql.query(`
    SELECT
      n.nspname AS schema_name,
      c.relname AS table_name,
      r.rolname AS table_owner
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles r ON r.oid = c.relowner
    WHERE c.relkind IN ('r', 'p')
      AND (
        (n.nspname = 'public' AND c.relname IN (
          'customers', 'categories', 'products', 'orders',
          'order_items', 'company_settings', 'tenants',
          'policy_documents', 'policy_passages'
        ))
        OR (n.nspname = 'staging' AND c.relname = 'flat_sales')
      )
    ORDER BY n.nspname, c.relname
  `);
  console.table(owners);
}
