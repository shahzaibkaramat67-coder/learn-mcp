import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveTenantRoute: vi.fn(),
  selectTenantDatabase: vi.fn(),
  provisionCompanySalesData: vi.fn(),
}));

vi.mock("../src/lib/tenant-router", () => ({
  resolveTenantRoute: mocks.resolveTenantRoute,
}));

vi.mock("../src/lib/tenant-database", () => ({
  selectTenantDatabase: mocks.selectTenantDatabase,
}));

vi.mock("../src/lib/sales-provisioning", () => ({
  provisionCompanySalesData: mocks.provisionCompanySalesData,
}));

import { routeTenantDatabase } from "../src/lib/tenant-database-router";

describe("Tenant database routing orchestration", () => {
  const shared = {
    connectionString: "postgres://shared-test",
  } as Hyperdrive;

  const enterprise = {
    connectionString: "postgres://enterprise-test",
  } as Hyperdrive;

  const bindings = {
    HYPERDRIVE: shared,
    HYPERDRIVE_ENTERPRISE: enterprise,
  };

  beforeEach(() => {
    vi.clearAllMocks();

    mocks.provisionCompanySalesData.mockResolvedValue(undefined);
  });

  it("selects and provisions the shared database", async () => {
    mocks.resolveTenantRoute.mockResolvedValue({
      orgId: "company-alpha",
      tier: "shared",
      databaseBindingName: "HYPERDRIVE",
    });

    mocks.selectTenantDatabase.mockReturnValue(shared);

    const result = await routeTenantDatabase(
      "postgres://registry-test",
      "company-alpha",
      bindings,
    );

    expect(mocks.resolveTenantRoute).toHaveBeenCalledWith(
      "postgres://registry-test",
      "company-alpha",
    );

    expect(mocks.selectTenantDatabase).toHaveBeenCalledWith(
      "HYPERDRIVE",
      bindings,
    );

    expect(mocks.provisionCompanySalesData).toHaveBeenCalledWith(
      "postgres://shared-test",
      "company-alpha",
    );

    expect(result).toEqual({
      orgId: "company-alpha",
      tier: "shared",
      databaseUrl: "postgres://shared-test",
    });
  });

  it("selects and provisions the enterprise database", async () => {
    mocks.resolveTenantRoute.mockResolvedValue({
      orgId: "company-beta",
      tier: "enterprise",
      databaseBindingName: "HYPERDRIVE_ENTERPRISE",
    });

    mocks.selectTenantDatabase.mockReturnValue(enterprise);

    const result = await routeTenantDatabase(
      "postgres://registry-test",
      "company-beta",
      bindings,
    );

    expect(mocks.selectTenantDatabase).toHaveBeenCalledWith(
      "HYPERDRIVE_ENTERPRISE",
      bindings,
    );

    expect(mocks.provisionCompanySalesData).toHaveBeenCalledWith(
      "postgres://enterprise-test",
      "company-beta",
    );

    expect(result).toEqual({
      orgId: "company-beta",
      tier: "enterprise",
      databaseUrl: "postgres://enterprise-test",
    });
  });

  it("does not provision when tenant routing fails", async () => {
    mocks.resolveTenantRoute.mockRejectedValue(
      new Error("Tenant is not registered in the tenant registry."),
    );

    await expect(
      routeTenantDatabase(
        "postgres://registry-test",
        "company-unknown",
        bindings,
      ),
    ).rejects.toThrow(
      "Tenant is not registered in the tenant registry.",
    );

    expect(mocks.selectTenantDatabase).not.toHaveBeenCalled();
    expect(mocks.provisionCompanySalesData).not.toHaveBeenCalled();
  });

  it("does not return success when sales provisioning fails", async () => {
    mocks.resolveTenantRoute.mockResolvedValue({
      orgId: "company-enterprise",
      tier: "enterprise",
      databaseBindingName: "HYPERDRIVE_ENTERPRISE",
    });

    mocks.selectTenantDatabase.mockReturnValue(enterprise);

    mocks.provisionCompanySalesData.mockRejectedValue(
      new Error("Sales provisioning failed."),
    );

    await expect(
      routeTenantDatabase(
        "postgres://registry-test",
        "company-enterprise",
        bindings,
      ),
    ).rejects.toThrow("Sales provisioning failed.");
  });
});