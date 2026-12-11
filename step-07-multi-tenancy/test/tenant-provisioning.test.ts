import { beforeEach, describe, expect, it, vi } from "vitest";

const postgresState = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  query: vi.fn(async () => [] as Record<string, unknown>[]),
  end: vi.fn(async () => {}),
}));

vi.mock("postgres", () => ({
  default: vi.fn(() => {
    return Object.assign(
      (..._args: unknown[]) => postgresState.query(),
      { end: postgresState.end },
    );
  }),
}));

import {
  provisionSharedTenant,
  reconcileTenantRegistry,
  recordTenantProvisioningFailure,
} from "../src/lib/tenant-provisioning";

describe("shared tenant provisioning", () => {
  beforeEach(() => {
    postgresState.rows = [];
    postgresState.query.mockReset();
    postgresState.query.mockImplementation(async () => postgresState.rows);
    postgresState.end.mockClear();
  });

  it("registers an ordinary organization as shared", async () => {
    postgresState.rows = [{
      tier: "shared",
      registered: true,
    }];

    await expect(
      provisionSharedTenant("postgres://shared-test", "org-new"),
    ).resolves.toEqual({
      tier: "shared",
      registered: true,
    });
  });

  it("treats repeated provisioning as idempotent", async () => {
    postgresState.rows = [{
      tier: "shared",
      registered: false,
    }];

    await expect(
      provisionSharedTenant("postgres://shared-test", "org-existing"),
    ).resolves.toEqual({
      tier: "shared",
      registered: false,
    });
  });

  it("does not downgrade an existing enterprise tenant", async () => {
    postgresState.rows = [{
      tier: "enterprise",
      registered: false,
    }];

    await expect(
      provisionSharedTenant("postgres://shared-test", "org-enterprise"),
    ).resolves.toEqual({
      tier: "enterprise",
      registered: false,
    });
  });

  it("rejects missing organization IDs", async () => {
    await expect(
      provisionSharedTenant("postgres://shared-test", ""),
    ).rejects.toThrow("A valid organization ID is required.");
  });
});

describe("tenant provisioning failure and reconciliation", () => {
  it("records provisioning failure in D1", async () => {
    const run = vi.fn(async () => ({ success: true }));
    const bind = vi.fn(() => ({ run }));
    const prepare = vi.fn(() => ({ bind }));
    const authDatabase = { prepare } as unknown as D1Database;

    await recordTenantProvisioningFailure(
      authDatabase,
      "org-failed",
      "registry unavailable",
    );

    expect(prepare).toHaveBeenCalledOnce();
    expect(bind).toHaveBeenCalled();
  });

  it("reconciles D1 organizations and clears pending state", async () => {
    postgresState.rows = [{
      tier: "shared",
      registered: true,
    }];

    const deleteRun = vi.fn(async () => ({ success: true }));
    const deleteBind = vi.fn(() => ({ run: deleteRun }));

    const all = vi.fn(async () => ({
      results: [{ id: "org-one" }, { id: "org-two" }],
    }));

    const prepare = vi.fn((sql: string) => {
      if (sql.includes("SELECT id")) {
        return { all };
      }

      return { bind: deleteBind };
    });

    const authDatabase = { prepare } as unknown as D1Database;

    await expect(
      reconcileTenantRegistry({
        authDatabase,
        sharedDatabaseUrl: "postgres://shared-test",
      }),
    ).resolves.toEqual({
      inspected: 2,
      registered: 2,
      failed: 0,
    });
  });

  it("counts only newly registered organizations during reconciliation", async () => {
    postgresState.query
      .mockResolvedValueOnce([{
        tier: "shared",
        registered: true,
      }])
      .mockResolvedValueOnce([{
        tier: "shared",
        registered: false,
      }]);

    const deleteRun = vi.fn(async () => ({ success: true }));
    const deleteBind = vi.fn(() => ({ run: deleteRun }));
    const all = vi.fn(async () => ({
      results: [{ id: "org-new" }, { id: "org-existing" }],
    }));

    const prepare = vi.fn((sql: string) => {
      if (sql.includes("SELECT id")) {
        return { all };
      }

      return { bind: deleteBind };
    });

    const authDatabase = { prepare } as unknown as D1Database;

    await expect(
      reconcileTenantRegistry({
        authDatabase,
        sharedDatabaseUrl: "postgres://shared-test",
      }),
    ).resolves.toEqual({
      inspected: 2,
      registered: 1,
      failed: 0,
    });
  });

  it("reports no new registrations for an all-existing tenant set", async () => {
    postgresState.rows = [{
      tier: "shared",
      registered: false,
    }];

    const deleteRun = vi.fn(async () => ({ success: true }));
    const deleteBind = vi.fn(() => ({ run: deleteRun }));
    const all = vi.fn(async () => ({
      results: [{ id: "org-existing" }],
    }));

    const prepare = vi.fn((sql: string) => {
      if (sql.includes("SELECT id")) {
        return { all };
      }

      return { bind: deleteBind };
    });

    const authDatabase = { prepare } as unknown as D1Database;

    await expect(
      reconcileTenantRegistry({
        authDatabase,
        sharedDatabaseUrl: "postgres://shared-test",
      }),
    ).resolves.toEqual({
      inspected: 1,
      registered: 0,
      failed: 0,
    });
  });

  it("records reconciliation failure when registry provisioning throws", async () => {
    postgresState.query.mockRejectedValue(
      new Error("registry unavailable"),
    );

    const run = vi.fn(async () => ({ success: true }));
    const bind = vi.fn(() => ({ run }));
    const all = vi.fn(async () => ({
      results: [{ id: "org-failed" }],
    }));

    const prepare = vi.fn((sql: string) => {
      if (sql.includes("SELECT id")) {
        return { all };
      }

      return { bind };
    });

    const authDatabase = { prepare } as unknown as D1Database;

    await expect(
      reconcileTenantRegistry({
        authDatabase,
        sharedDatabaseUrl: "postgres://shared-test",
      }),
    ).resolves.toEqual({
      inspected: 1,
      registered: 0,
      failed: 1,
    });
  });
});
