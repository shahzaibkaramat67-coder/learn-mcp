import postgres from "postgres";

export type SharedTenantProvisioningResult = {
  tier: "shared" | "enterprise";
  registered: boolean;
};

export async function provisionSharedTenant(
  sharedDatabaseUrl: string,
  orgId: string,
): Promise<SharedTenantProvisioningResult> {
  if (!sharedDatabaseUrl) {
    throw new Error("Shared database connection is missing.");
  }

  if (!orgId || orgId.trim() === "") {
    throw new Error("A valid organization ID is required.");
  }

  const sql = postgres(sharedDatabaseUrl, {
    max: 1,
    prepare: false,
  });

  try {
    const rows = await sql`
      SELECT *
      FROM public.register_shared_tenant(${orgId}::text)
    `;

    if (rows.length !== 1) {
      throw new Error("Tenant provisioning returned no result.");
    }

    const tier = rows[0].tier;

    if (tier !== "shared" && tier !== "enterprise") {
      throw new Error("Tenant provisioning returned an invalid tier.");
    }

    return {
      tier,
      registered: Boolean(rows[0].registered),
    };
  } finally {
    await sql.end();
  }
}

export async function recordTenantProvisioningFailure(
  authDatabase: D1Database,
  orgId: string,
  reason: string,
): Promise<void> {
  const timestamp = new Date().toISOString();

  await authDatabase
    .prepare(
      `INSERT INTO tenant_provisioning_pending (
         orgId,
         reason,
         attempts,
         createdAt,
         updatedAt
       ) VALUES (?, ?, 1, ?, ?)
       ON CONFLICT(orgId) DO UPDATE SET
         reason = excluded.reason,
         attempts = attempts + 1,
         updatedAt = excluded.updatedAt`,
    )
    .bind(orgId, reason.slice(0, 1000), timestamp, timestamp)
    .run();
}

export async function reconcileTenantRegistry(params: {
  authDatabase: D1Database;
  sharedDatabaseUrl: string;
}): Promise<{
  inspected: number;
  registered: number;
  failed: number;
}> {
  if (!params.sharedDatabaseUrl) {
    throw new Error("Shared database connection is missing.");
  }

  const organizations = await params.authDatabase
    .prepare(
      `SELECT id
       FROM organization
       ORDER BY id`,
    )
    .all<{ id: string }>();

  let registered = 0;
  let failed = 0;

  for (const organization of organizations.results) {
    try {
      const result = await provisionSharedTenant(
        params.sharedDatabaseUrl,
        organization.id,
      );
      if (result.registered) {
        registered += 1;
      }

      await params.authDatabase
        .prepare(
          `DELETE FROM tenant_provisioning_pending
           WHERE orgId = ?`,
        )
        .bind(organization.id)
        .run();
    } catch (error) {
      failed += 1;

      await recordTenantProvisioningFailure(
        params.authDatabase,
        organization.id,
        error instanceof Error ? error.message : "Unknown provisioning error",
      );
    }
  }

  return {
    inspected: organizations.results.length,
    registered,
    failed,
  };
}
