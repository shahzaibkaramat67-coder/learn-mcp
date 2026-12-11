import { resolveTenantRoute } from "./tenant-router";
import { selectTenantDatabase } from "./tenant-database";
import { provisionCompanySalesData } from "./sales-provisioning";

export type TenantDatabaseRoutingResult = {
  orgId: string;
  tier: "shared" | "enterprise";
  databaseUrl: string;
};

/**
 * Resolves the authenticated company's database,
 * selects its binding, and provisions its sales data.
 */
export async function routeTenantDatabase(
  sharedDatabaseUrl: string,
  orgId: string,
  bindings: {
    HYPERDRIVE: Hyperdrive;
    HYPERDRIVE_ENTERPRISE: Hyperdrive;
  },
): Promise<TenantDatabaseRoutingResult> {
  const tenantRoute = await resolveTenantRoute(
    sharedDatabaseUrl,
    orgId,
  );

  const selectedDatabase = selectTenantDatabase(
    tenantRoute.databaseBindingName,
    bindings,
  );

  const databaseUrl = selectedDatabase.connectionString;

  await provisionCompanySalesData(databaseUrl, orgId);

  return {
    orgId,
    tier: tenantRoute.tier,
    databaseUrl,
  };
}