import { neon } from "@neondatabase/serverless";

async function inspect(label, connectionString) {
  console.log(`\n===== ${label} =====`);

  if (!connectionString) {
    console.log("SKIPPED: connection string is missing.");
    return;
  }

  const sql = neon(connectionString);

  const identity = await sql.query(`
    SELECT
      current_database() AS database_name,
      current_user AS connected_role,
      current_schema() AS current_schema,
      version() AS postgres_version
  `);

  console.log("DATABASE IDENTITY:");
  console.log(identity);

  const objects = await sql.query(`
    SELECT
      to_regclass('public.schema_migrations') AS migration_table,
      to_regclass('public.tenants') AS tenants_table,
      to_regclass('public.orders') AS orders_table,
      to_regclass('public.products') AS products_table,
      to_regclass('public.customers') AS customers_table
  `);

  console.log("SCHEMA OBJECTS:");
  console.log(objects);

  const roles = await sql.query(`
    SELECT rolname, rolsuper, rolcreatedb, rolcreaterole
    FROM pg_roles
    WHERE rolname IN ('learn_mcp_app', 'neondb_owner')
    ORDER BY rolname
  `);

  console.log("APPLICATION / OWNER ROLES:");
  console.log(roles);

  const tables = await sql.query(`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
    ORDER BY tablename
  `);

  console.log("PUBLIC TABLES:");
  console.log(tables.map(row => row.tablename));

  const migrationTable = objects[0]?.migration_table;

  if (migrationTable) {
    const applied = await sql.query(`
      SELECT name, applied_at
      FROM public.schema_migrations
      ORDER BY name
    `);

    console.log("APPLIED MIGRATIONS:");
    console.log(applied);
  } else {
    console.log("APPLIED MIGRATIONS: tracking table does not exist.");
  }
}

await inspect("STEP 09 SHARED BRANCH", process.env.ADMIN_DATABASE_URL);
await inspect("STEP 09 ENTERPRISE BRANCH", process.env.ENTERPRISE_ADMIN_DATABASE_URL);
