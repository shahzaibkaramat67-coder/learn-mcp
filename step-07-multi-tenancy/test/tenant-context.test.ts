
import { describe, expect, it } from "vitest";
import {
  createTenantEnvelope,
  parseTenantRole,
  tenantKey,
  tenantObjectName,
  tenantResourceUri,
  type TenantContext,
  type TenantEnvelope,
} from "../src/lib/tenant-context";
import { canRemoveMember, hasMemberRole } from "../src/lib/member-safety";

const context: TenantContext = {
  orgId: "company-alpha",
  userId: "user-123",
  role: "admin",
  tier: "shared",
};

describe("tenantKey", () => {
  it("creates the required company settings key", () => {
    expect(tenantKey(context, "settings")).toBe(
      "org:company-alpha:settings",
    );
  });

  it("supports multiple key segments", () => {
    expect(tenantKey(context, "cache", "products")).toBe(
      "org:company-alpha:cache:products",
    );
  });

  it("rejects an empty organization ID", () => {
    expect(() => tenantKey({ orgId: "" }, "settings")).toThrow(
      "A valid tenant organization ID is required.",
    );
  });

  it("rejects empty key segments", () => {
    expect(() => tenantKey(context, "settings", "")).toThrow(
      "Tenant key segments cannot be empty.",
    );
  });

  it("does not include the user ID in company-scoped keys", () => {
    const anotherMember = { ...context, userId: "user-456" };

    expect(tenantKey(context, "settings")).toBe(
      tenantKey(anotherMember, "settings"),
    );
  });

  it("creates different settings keys for different companies", () => {
    const beta = { ...context, orgId: "company-beta" };

    expect(tenantKey(context, "settings")).not.toBe(
      tenantKey(beta, "settings"),
    );
  });
});

describe("tenantObjectName", () => {
  it("creates a stable company-scoped object name", () => {
    expect(tenantObjectName(context)).toBe("org:company-alpha");
  });

  it("rejects an empty organization ID", () => {
    expect(() => tenantObjectName({ orgId: "" })).toThrow(
      "A valid tenant organization ID is required.",
    );
  });
});

// Compile-time check for the standard envelope shape.
const envelope: TenantEnvelope = {
  orgId: "company-alpha",
  userId: "user-123",
  requestId: "request-001",
};

it("defines the expected tenant envelope fields", () => {
  expect(envelope).toEqual({
    orgId: "company-alpha",
    userId: "user-123",
    requestId: "request-001",
  });
});

describe("tenantEnvelope", () => {
  it("creates an envelope for queue, workflow and event work", () => {
    expect(createTenantEnvelope(context, "request-002")).toEqual({
      orgId: "company-alpha",
      userId: "user-123",
      requestId: "request-002",
    });
  });

  it("rejects missing envelope fields", () => {
    expect(() =>
      createTenantEnvelope(
        { orgId: "company-alpha", userId: "" },
        "request",
      ),
    ).toThrow("A valid tenant user ID is required.");
  });
});

describe("tenantResourceUri", () => {
  it("creates a company-scoped resource URI", () => {
    expect(tenantResourceUri(context, "note", "note-123")).toBe(
      "stockroom://org/company-alpha/note/note-123",
    );
  });

  it("does not allow another company's URI to resolve for this tenant", () => {
    const betaUri = tenantResourceUri(
      { orgId: "company-beta" },
      "note",
      "note-123",
    );

    expect(betaUri).not.toBe(
      tenantResourceUri(context, "note", "note-123"),
    );
  });

  it("encodes special characters in resource URI segments", () => {
    expect(
      tenantResourceUri(
        { orgId: "company/alpha" },
        "sales report",
        "report #1",
      ),
    ).toBe(
      "stockroom://org/company%2Falpha/sales%20report/report%20%231",
    );
  });

  it("rejects an empty resource type", () => {
    expect(() =>
      tenantResourceUri(context, "", "note-123"),
    ).toThrow("A resource type is required.");
  });

  it("rejects an empty resource ID", () => {
    expect(() =>
      tenantResourceUri(context, "note", ""),
    ).toThrow("A resource ID is required.");
  });
});

describe("parseTenantRole", () => {
  it("accepts current organization roles", () => {
    expect(parseTenantRole("admin")).toBe("admin");
    expect(parseTenantRole("member")).toBe("member");
  });

  it("rejects unknown or stale roles", () => {
    expect(parseTenantRole("owner")).toBeNull();
  });
});

describe("member removal safety", () => {
  it("recognizes admin and member roles", () => {
    expect(hasMemberRole("admin", "admin")).toBe(true);
    expect(hasMemberRole("member", "admin")).toBe(false);
    expect(hasMemberRole("member,admin", "admin")).toBe(true);
    expect(hasMemberRole(" member , admin ", "admin")).toBe(true);
    expect(hasMemberRole("member,\tadmin", "admin")).toBe(true);
  });

  it("allows removal of a member with no admin restriction", () => {
    expect(
      canRemoveMember({
        targetRole: "member",
        adminCount: 1,
      }),
    ).toBe(true);
  });

  it("allows removal of an administrator when another administrator remains", () => {
    expect(
      canRemoveMember({
        targetRole: "admin",
        adminCount: 2,
      }),
    ).toBe(true);
  });

  it("blocks removal of the last administrator", () => {
    expect(
      canRemoveMember({
        targetRole: "admin",
        adminCount: 1,
      }),
    ).toBe(false);
  });

  it("blocks removal of the last administrator in a compound role", () => {
    expect(
      canRemoveMember({
        targetRole: "member,admin",
        adminCount: 1,
      }),
    ).toBe(false);
  });
});
