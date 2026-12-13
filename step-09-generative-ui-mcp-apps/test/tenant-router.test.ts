import { beforeEach, describe, expect, it, vi } from "vitest";

const mockState = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  query: vi.fn(async () => [] as Record<string, unknown>[]),
  end: vi.fn(async () => {}),
}));

vi.mock("postgres", () => ({
  default: vi.fn(() => {
    const client = Object.assign(
      (..._args: unknown[]) => mockState.query(),
      { end: mockState.end },
    );

    return client;
  }),
}));

import { resolveTenantRoute } from "../src/lib/tenant-router";

describe("Tenant router", () => {
  beforeEach(() => {
    mockState.rows = [];
    mockState.query.mockReset();
    mockState.query.mockImplementation(async () => mockState.rows);
    mockState.end.mockClear();
  });

  it("rejects an unregistered company instead of silently routing it shared", async () => {
    mockState.rows = [];

    await expect(
      resolveTenantRoute(
        "postgres://shared-test",
        "company-shared",
      ),
    ).rejects.toThrow("Tenant is not registered in the tenant registry.");
    expect(mockState.end).toHaveBeenCalledOnce();
  });

  it("routes a registered shared company to HYPERDRIVE", async () => {
    mockState.rows = [{
      org_id: "company-shared",
      tier: "shared",
      database_binding_name: "HYPERDRIVE",
    }];

    const result = await resolveTenantRoute(
      "postgres://shared-test",
      "company-shared",
    );

    expect(result.databaseBindingName).toBe("HYPERDRIVE");
    expect(result.tier).toBe("shared");
  });

  it("routes an enterprise company to HYPERDRIVE_ENTERPRISE", async () => {
    mockState.rows = [{
      org_id: "company-enterprise",
      tier: "enterprise",
      database_binding_name: "HYPERDRIVE_ENTERPRISE",
    }];

    const result = await resolveTenantRoute(
      "postgres://shared-test",
      "company-enterprise",
    );

    expect(result).toEqual({
      orgId: "company-enterprise",
      tier: "enterprise",
      databaseBindingName: "HYPERDRIVE_ENTERPRISE",
    });
  });

  it("rejects an invalid tenant tier", async () => {
    mockState.rows = [{
      org_id: "company-invalid",
      tier: "unknown",
      database_binding_name: "HYPERDRIVE",
    }];

    await expect(
      resolveTenantRoute("postgres://shared-test", "company-invalid"),
    ).rejects.toThrow("Invalid tenant tier in registry.");
  });

  it("rejects a mismatched database binding", async () => {
    mockState.rows = [{
      org_id: "company-enterprise",
      tier: "enterprise",
      database_binding_name: "HYPERDRIVE",
    }];

    await expect(
      resolveTenantRoute("postgres://shared-test", "company-enterprise"),
    ).rejects.toThrow("Tenant tier and database binding do not match.");
  });

  it("rejects a missing database connection", async () => {
    await expect(
      resolveTenantRoute("", "company-shared"),
    ).rejects.toThrow("Shared database connection is missing.");
  });

  it("rejects an empty organization ID", async () => {
    await expect(
      resolveTenantRoute("postgres://shared-test", ""),
    ).rejects.toThrow("A valid authenticated organization ID is required.");
  });

  it("rejects the demo organization ID", async () => {
    await expect(
      resolveTenantRoute("postgres://shared-test", "demo-org"),
    ).rejects.toThrow("A valid authenticated organization ID is required.");
  });
});
