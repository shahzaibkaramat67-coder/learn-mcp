import postgres from "postgres";

export type TenantTier = "shared" | "enterprise";

export type TenantRoute = {
  orgId: string;
  tier: TenantTier;
  databaseBindingName: "HYPERDRIVE" | "HYPERDRIVE_ENTERPRISE";
};

/**
 * Resolve tenant routing metadata from the shared control-plane database.
 * The organization ID must come from the verified authentication context.
 */
export async function resolveTenantRoute(
  sharedDatabaseUrl: string,
  orgId: string,
): Promise<TenantRoute> {
  if (!sharedDatabaseUrl) {
    throw new Error("Shared database connection is missing.");
  }

  if (!orgId || orgId.trim() === "" || orgId === "demo-org") {
    throw new Error("A valid authenticated organization ID is required.");
  }

  const sql = postgres(sharedDatabaseUrl, {
    max: 1,
    prepare: false,
  });

  try {
    const rows = await sql`
      SELECT org_id, tier, database_binding_name
      FROM public.tenants
      WHERE org_id = ${orgId}
      LIMIT 1
    `;

    // Unknown organizations must fail closed. This prevents a stale or missing
    // registry row from silently assigning a customer to shared infrastructure.
    if (rows.length === 0) {
      throw new Error("Tenant is not registered in the tenant registry.");
    }

    const tenant = rows[0];

    if (tenant.tier !== "shared" && tenant.tier !== "enterprise") {
      throw new Error("Invalid tenant tier in registry.");
    }

    const expectedBinding =
      tenant.tier === "enterprise"
        ? "HYPERDRIVE_ENTERPRISE"
        : "HYPERDRIVE";

    if (tenant.database_binding_name !== expectedBinding) {
      throw new Error("Tenant tier and database binding do not match.");
    }

    return {
      orgId,
      tier: tenant.tier,
      databaseBindingName: expectedBinding,
    };
  } finally {
    await sql.end();
  }
}
