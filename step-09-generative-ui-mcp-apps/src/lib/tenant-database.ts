import type { TenantRoute } from "./tenant-router";

export type TenantDatabaseBindings = {
  HYPERDRIVE: Hyperdrive;
  HYPERDRIVE_ENTERPRISE: Hyperdrive;
};

export function selectTenantDatabase(
  databaseBindingName: TenantRoute["databaseBindingName"] | string,
  bindings: TenantDatabaseBindings,
): Hyperdrive {
  switch (databaseBindingName) {
    case "HYPERDRIVE":
      return bindings.HYPERDRIVE;

    case "HYPERDRIVE_ENTERPRISE":
      return bindings.HYPERDRIVE_ENTERPRISE;

    default:
      throw new Error(
        "Tenant registry contains an unsupported database binding.",
      );
  }
}
