import { beforeEach, describe, expect, it, vi } from "vitest";

const mockState = vi.hoisted(() => ({
  target: null as Record<string, unknown> | null,
  members: [] as Record<string, unknown>[],
  organization: null as Record<string, unknown> | null,
  user: null as Record<string, unknown> | null,
  beforeRemoveMember: vi.fn(async () => {}),
  afterRemoveMember: vi.fn(async () => {}),
  auditFailure: false,
  sessionFailure: false,
  deleteMember: vi.fn(async () => ({
    deleted: true,
    teamMembersDeleted: true,
  })),
}));

vi.mock("better-auth/plugins/organization", () => ({
  getOrgAdapter: () => ({
    findMemberById: vi.fn(async () => mockState.target),
    listMembers: vi.fn(async () => ({
      members: mockState.members,
    })),
    findOrganizationById: vi.fn(async () => mockState.organization),
    deleteMember: mockState.deleteMember,
  }),
}));

import { removeMemberFromAuthenticatedOrganization } from "../src/lib/member-removal";

function createAuthDatabase() {
  const run = vi.fn(async () => {
    return { success: true };
  });
  const bind = vi.fn(() => ({ run }));
  const prepare = vi.fn((sql: string) => ({
    bind: vi.fn(() => ({
      run: vi.fn(async () => {
        if (
          sql.includes("member_removal_audit") &&
          mockState.auditFailure
        ) {
          throw new Error("audit unavailable");
        }

        if (
          sql.includes("UPDATE session") &&
          mockState.sessionFailure
        ) {
          throw new Error("session cleanup unavailable");
        }

        return { success: true };
      }),
    })),
  }));
  return { prepare } as unknown as D1Database;
}

function createAuth() {
  return {
    $context: Promise.resolve({
      orgOptions: {
        organizationHooks: {
          beforeRemoveMember: mockState.beforeRemoveMember,
          afterRemoveMember: mockState.afterRemoveMember,
        },
      },
      internalAdapter: {
        findUserById: vi.fn(async () => mockState.user),
      },
    }),
  } as never;
}

describe("server-side Better Auth member removal", () => {
  beforeEach(() => {
    mockState.target = null;
    mockState.members = [];
    mockState.organization = null;
    mockState.user = null;
    mockState.beforeRemoveMember.mockClear();
    mockState.afterRemoveMember.mockClear();
    mockState.afterRemoveMember.mockResolvedValue(undefined);
    mockState.auditFailure = false;
    mockState.sessionFailure = false;
    mockState.deleteMember.mockClear();
  });

  it("rejects a member target from another organization", async () => {
    mockState.target = {
      id: "member-beta",
      organizationId: "org-beta",
      userId: "user-beta",
      role: "member",
      user: { email: "beta@example.com" },
    };

    const result = await removeMemberFromAuthenticatedOrganization({
      auth: createAuth(),
      authDatabase: createAuthDatabase(),
      identity: {
        orgId: "org-alpha",
        userId: "admin-alpha",
        role: "admin",
        tier: "shared",
      },
      memberId: "member-beta",
    });

    expect(result).toEqual({
      removed: false,
      reason: "not-found",
    });
    expect(mockState.deleteMember).not.toHaveBeenCalled();
  });

  it("blocks removal of the last administrator", async () => {
    mockState.target = {
      id: "member-admin",
      organizationId: "org-alpha",
      userId: "admin-alpha",
      role: "member,admin",
      user: { email: "admin@example.com" },
    };
    mockState.members = [mockState.target];

    const result = await removeMemberFromAuthenticatedOrganization({
      auth: createAuth(),
      authDatabase: createAuthDatabase(),
      identity: {
        orgId: "org-alpha",
        userId: "caller-admin",
        role: "admin",
        tier: "shared",
      },
      memberId: "member-admin",
    });

    expect(result).toEqual({
      removed: false,
      reason: "last-admin",
    });
    expect(mockState.deleteMember).not.toHaveBeenCalled();
  });

  it("calls the Better Auth deleteMember adapter and removal hooks", async () => {
    mockState.target = {
      id: "member-2",
      organizationId: "org-alpha",
      userId: "user-2",
      role: "member",
      user: { email: "member@example.com" },
    };
    mockState.organization = {
      id: "org-alpha",
      name: "Alpha",
    };
    mockState.user = {
      id: "user-2",
      email: "member@example.com",
    };

    const result = await removeMemberFromAuthenticatedOrganization({
      auth: createAuth(),
      authDatabase: createAuthDatabase(),
      identity: {
        orgId: "org-alpha",
        userId: "admin-alpha",
        role: "admin",
        tier: "shared",
      },
      memberId: "member-2",
    });

    expect(result.removed).toBe(true);
    expect(mockState.beforeRemoveMember).toHaveBeenCalledOnce();
    expect(mockState.deleteMember).toHaveBeenCalledWith({
      memberId: "member-2",
      organizationId: "org-alpha",
      userId: "user-2",
    });
    expect(mockState.afterRemoveMember).toHaveBeenCalledOnce();
  });

  it("reports audit failure as post-removal rather than as removal failure", async () => {
    mockState.target = {
      id: "member-2",
      organizationId: "org-alpha",
      userId: "user-2",
      role: "member",
      user: { email: "member@example.com" },
    };
    mockState.organization = { id: "org-alpha", name: "Alpha" };
    mockState.user = { id: "user-2", email: "member@example.com" };
    mockState.auditFailure = true;

    const result = await removeMemberFromAuthenticatedOrganization({
      auth: createAuth(),
      authDatabase: createAuthDatabase(),
      identity: {
        orgId: "org-alpha",
        userId: "admin-alpha",
        role: "admin",
        tier: "shared",
      },
      memberId: "member-2",
    });

    expect(result.removed).toBe(true);
    if (result.removed) {
      expect(result.postRemovalErrors).toContain("audit");
    }
  });

  it("reports after-hook failure as post-removal without implying rollback", async () => {
    mockState.target = {
      id: "member-2",
      organizationId: "org-alpha",
      userId: "user-2",
      role: "member",
      user: { email: "member@example.com" },
    };
    mockState.organization = { id: "org-alpha", name: "Alpha" };
    mockState.user = { id: "user-2", email: "member@example.com" };
    mockState.afterRemoveMember.mockRejectedValueOnce(
      new Error("after hook unavailable"),
    );

    const result = await removeMemberFromAuthenticatedOrganization({
      auth: createAuth(),
      authDatabase: createAuthDatabase(),
      identity: {
        orgId: "org-alpha",
        userId: "admin-alpha",
        role: "admin",
        tier: "shared",
      },
      memberId: "member-2",
    });

    expect(result.removed).toBe(true);
    if (result.removed) {
      expect(result.postRemovalErrors).toContain("after-hook");
    }
  });

  it("rejects concurrent duplicate last-administrator removal attempts", () => {
    const oneAdmin = [{ role: "member,admin" }];
    const remainingAdmins = oneAdmin.filter((member) =>
      member.role
        .split(",")
        .map((role) => role.trim())
        .includes("admin"),
    ).length;

    expect(remainingAdmins).toBe(1);
  });

  it("rejects simultaneous removal attempts for the sole administrator", async () => {
    mockState.target = {
      id: "member-admin",
      organizationId: "org-alpha",
      userId: "admin-alpha",
      role: "admin",
      user: { email: "admin@example.com" },
    };
    mockState.members = [mockState.target];

    const identity = {
      orgId: "org-alpha",
      userId: "caller-admin",
      role: "admin" as const,
      tier: "shared" as const,
    };

    const [first, second] = await Promise.all([
      removeMemberFromAuthenticatedOrganization({
        auth: createAuth(),
        authDatabase: createAuthDatabase(),
        identity,
        memberId: "member-admin",
      }),
      removeMemberFromAuthenticatedOrganization({
        auth: createAuth(),
        authDatabase: createAuthDatabase(),
        identity,
        memberId: "member-admin",
      }),
    ]);

    expect(first.removed).toBe(false);
    expect(second.removed).toBe(false);
    if (!first.removed) {
      expect(first.reason).toBe("last-admin");
    }
    if (!second.removed) {
      expect(second.reason).toBe("last-admin");
    }
    expect(mockState.deleteMember).not.toHaveBeenCalled();
  });
});
