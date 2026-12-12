
import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.ADMIN_DATABASE_URL);

const rows = await sql.query(`
  SELECT
    n.nspname AS schema_name,
    p.proname AS function_name,
    pg_get_userbyid(p.proowner) AS function_owner,
    p.prosecdef AS security_definer,
    has_function_privilege(
      'learn_mcp_app',
      p.oid,
      'EXECUTE'
    ) AS app_can_execute,
    COALESCE(
      bool_or(
        acl.grantee = 0
        AND acl.privilege_type = 'EXECUTE'
      ),
      false
    ) AS public_can_execute
  FROM pg_proc p
  JOIN pg_namespace n
    ON n.oid = p.pronamespace
  CROSS JOIN LATERAL aclexplode(
    COALESCE(p.proacl, acldefault('f', p.proowner))
  ) AS acl
  WHERE n.nspname = 'public'
    AND p.proname = 'provision_company_sales_data'
  GROUP BY n.nspname, p.proname, p.proowner, p.prosecdef, p.oid
`);

console.table(rows);
