import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL, {
  max: 1,
  prepare: false,
});

try {
  const result = await sql`
    SELECT
      current_user,
      has_table_privilege(
        current_user,
        'public.company_settings',
        'SELECT'
      ) AS can_select,
      has_table_privilege(
        current_user,
        'public.company_settings',
        'INSERT'
      ) AS can_insert,
      has_function_privilege(
        current_user,
        'public.update_company_settings(text,character varying,smallint,numeric)',
        'EXECUTE'
      ) AS can_update
  `;

  console.log(result);
} finally {
  await sql.end();
}
