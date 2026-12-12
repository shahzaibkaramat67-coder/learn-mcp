import postgres from "postgres";

const organizations = [
  {
    label: "First organization (Shared)",
    id: "9iZxwsJT9ulPsIYUJYIp486xRp20sw8Z",
  },
  {
    label: "Second organization (Enterprise)",
    id: "bAq7zU11Vw31pw6C0OCZ3ofAYh3SLDp0",
  },
];

async function inspectDatabase(label, connectionString, orgIds, checkRegistry) {
  const sql = postgres(connectionString, {
    max: 1,
    prepare: false,
    readOnly: true,
  });

  try {
    const identity = await sql`
      SELECT current_database() AS database,
             current_user AS connected_role
    `;

    console.log(`\n=== ${label} ===`);
    console.table(identity);

    if (checkRegistry) {
      for (const org of organizations) {
        const registry = await sql`
          SELECT org_id, tier, database_binding_name
          FROM public.tenants
          WHERE org_id = ${org.id}
        `;

        console.log(`${org.label} — control-plane registry:`);
        console.table(registry);
      }
    }

    for (const org of orgIds) {
      const counts = await sql`
        SELECT
          ${org.id} AS org_id,
          (SELECT count(*)::int FROM public.sales_provisioning
           WHERE org_id = ${org.id}) AS provisioning_records,
          (SELECT count(*)::int FROM staging.flat_sales
           WHERE org_id = ${org.id}) AS flat_sales_rows,
          (SELECT count(*)::int FROM public.orders
           WHERE org_id = ${org.id}) AS order_rows
      `;

      console.log(`${org.label} — data counts:`);
      console.table(counts);
    }
  } finally {
    await sql.end();
  }
}

await inspectDatabase(
  "SHARED DATABASE",
  process.env.ADMIN_DATABASE_URL,
  organizations,
  true,
);

await inspectDatabase(
  "ENTERPRISE DATABASE",
  process.env.ENTERPRISE_ADMIN_DATABASE_URL,
  [organizations[1]],
  false,
);
