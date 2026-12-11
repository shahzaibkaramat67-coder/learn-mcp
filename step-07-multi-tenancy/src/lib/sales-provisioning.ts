
import postgres from "postgres";

/**
 * Provisions sales data for an authenticated company.
 *
 * The restricted application role can only execute the protected
 * PostgreSQL function. The function performs all inserts securely.
 */
export async function provisionCompanySalesData(
  databaseUrl: string,
  orgId: string,
): Promise<void> {
  if (!databaseUrl) {
    throw new Error("Hyperdrive connection string is missing.");
  }

  if (!orgId || orgId.trim() === "" || orgId === "demo-org") {
    throw new Error("A valid company organization ID is required.");
  }

  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
  });

  try {
    await sql.begin(async (tx) => {
      await tx`
        SELECT set_config('app.current_org_id', ${orgId}, true)
      `;

      await tx`
        SELECT public.provision_company_sales_data(${orgId})
      `;
    });
  } finally {
    await sql.end();
  }
}
