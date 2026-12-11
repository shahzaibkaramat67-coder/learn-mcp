import { describe, expect, it } from "vitest";
import {
  selectTenantDatabase,
  type TenantDatabaseBindings,
} from "../src/lib/tenant-database";

describe("selectTenantDatabase", () => {
  const shared = {
    connectionString: "postgres://shared-test",
  } as Hyperdrive;

  const enterprise = {
    connectionString: "postgres://enterprise-test",
  } as Hyperdrive;

  const bindings: TenantDatabaseBindings = {
    HYPERDRIVE: shared,
    HYPERDRIVE_ENTERPRISE: enterprise,
  };

  it("selects the shared database binding", () => {
    expect(selectTenantDatabase("HYPERDRIVE", bindings)).toBe(shared);
  });

  it("selects the enterprise database binding", () => {
    expect(
      selectTenantDatabase("HYPERDRIVE_ENTERPRISE", bindings),
    ).toBe(enterprise);
  });

  it("rejects an unsupported database binding", () => {
    expect(() =>
      selectTenantDatabase("INVALID_BINDING", bindings),
    ).toThrow("Tenant registry contains an unsupported database binding.");
  });
});
