import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  begin: vi.fn(),
  end: vi.fn(async () => {}),
  transactionRows: [] as Record<string, unknown>[],
  transactionQueries: [] as {
    sql: string;
    values: unknown[];
  }[],
  orgAdapter: {
    findMemberByEmail: vi.fn(),
    findPendingInvitation: vi.fn(),
    createInvitation: vi.fn(),
  },
  removeMember: vi.fn(),
}));

vi.mock("postgres", () => ({
  default: vi.fn(() => ({
    begin: mocks.begin,
    end: mocks.end,
  })),
}));

vi.mock("better-auth/plugins/organization", () => ({
  getOrgAdapter: () => mocks.orgAdapter,
}));

vi.mock("../src/lib/member-removal", () => ({
  removeMemberFromAuthenticatedOrganization: mocks.removeMember,
}));

import { registerCompanyTools } from "../src/lib/company-tools";

type ToolHandler = (args?: any) => Promise<any>;

function createHarness(role: "admin" | "member" = "admin") {
  const handlers = new Map<string, ToolHandler>();
  const configs = new Map<string, any>();

  const server = {
    registerTool: vi.fn((name: string, config: any, handler: ToolHandler) => {
      configs.set(name, config);
      handlers.set(name, handler);
    }),
  };

   const kv = {
    get: vi.fn(async (_key: string, _type?: "json") => null as any),
    put: vi.fn(async (_key: string, _value: string, _options?: any) => {}),
    delete: vi.fn(async (_key: string) => {}),
  };

  const authDatabase = {
    prepare: vi.fn((_query: string) => ({
      bind: vi.fn((..._values: unknown[]) => ({
        all: vi.fn(async () => ({ results: [] })),
      })),
    })),
  };

  const identity = {
    orgId: "company-alpha",
    userId: "user-alpha",
    role,
    tier: "shared" as const,
  };

  const auth = {
    $context: Promise.resolve({
      internalAdapter: {
        findUserById: vi.fn(async () => ({
          id: "user-alpha",
          name: "Company Admin",
          email: "admin@example.com",
        })),
      },
    }),
  };

  registerCompanyTools(
    server,
    "postgres://unit-test",
    "http://localhost:8787",
    kv as unknown as KVNamespace,
    authDatabase as unknown as D1Database,
    identity,
    auth as any,
  );

  return {
    handlers,
    configs,
    kv,
    authDatabase,
    identity,
  };
}

describe("company MCP tools", () => {
  beforeEach(() => {
    mocks.begin.mockReset();
    mocks.end.mockClear();
    mocks.transactionRows = [];
    mocks.transactionQueries = [];

    mocks.orgAdapter.findMemberByEmail.mockReset();
    mocks.orgAdapter.findPendingInvitation.mockReset();
    mocks.orgAdapter.createInvitation.mockReset();

    mocks.orgAdapter.findMemberByEmail.mockResolvedValue(null);
    mocks.orgAdapter.findPendingInvitation.mockResolvedValue(null);

    mocks.removeMember.mockReset();

    mocks.begin.mockImplementation(async (callback) => {
      const tx = vi.fn(async (
        strings: TemplateStringsArray,
        ...values: unknown[]
      ) => {
        mocks.transactionQueries.push({
          sql: strings.join("?"),
          values,
        });

        if (strings.join("").includes("set_config")) {
          return [];
        }

        return mocks.transactionRows;
      });

      return callback(tx);
    });
  });

  it("registers all six company tools without caller-supplied tenant identity fields", () => {
    const { configs } = createHarness();

    const expectedTools = [
      "list_my_companies",
      "list_company_members",
      "get_company_settings",
      "update_company_settings",
      "invite_member",
      "remove_member",
    ];

    expect([...configs.keys()]).toEqual(expectedTools);

    for (const name of expectedTools) {
      const schema = configs.get(name).inputSchema;
      const fields = Object.keys(schema.shape);

      expect(fields).not.toContain("orgId");
      expect(fields).not.toContain("companyId");
      expect(fields).not.toContain("userId");
    }
  });

  it("denies a regular member access to the company member list", async () => {
    const { handlers, authDatabase } = createHarness("member");

    const result = await handlers.get("list_company_members")!();

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Admin role required");
    expect(authDatabase.prepare).not.toHaveBeenCalled();
  });

  it("denies a regular member permission to update company settings", async () => {
    const { handlers } = createHarness("member");

    const result = await handlers.get("update_company_settings")!({
      currency: "EUR",
      fiscalYearStartMonth: 4,
      salesThreshold: 1000,
    });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Admin role required");
    expect(mocks.begin).not.toHaveBeenCalled();
  });

  it("returns cached settings only when the cached organization matches", async () => {
    const { handlers, kv } = createHarness();

    kv.get.mockResolvedValue({
      orgId: "company-alpha",
      currency: "GBP",
      fiscalYearStartMonth: 4,
      salesThreshold: "500.00",
    });

    const result = await handlers.get("get_company_settings")!();

    expect(result.structuredContent).toEqual({
      orgId: "company-alpha",
      currency: "GBP",
      fiscalYearStartMonth: 4,
      salesThreshold: "500.00",
    });
    expect(mocks.begin).not.toHaveBeenCalled();
  });

  it("ignores another organization's cached settings and reads within the authenticated tenant transaction", async () => {
    const { handlers, kv } = createHarness();

    kv.get.mockResolvedValue({
      orgId: "company-beta",
      currency: "EUR",
      fiscalYearStartMonth: 7,
      salesThreshold: "900.00",
    });

    mocks.transactionRows = [{
      orgId: "company-alpha",
      currency: "USD",
      fiscalYearStartMonth: 1,
      salesThreshold: "0.00",
    }];

    const result = await handlers.get("get_company_settings")!();

    expect(result.structuredContent.orgId).toBe("company-alpha");
    expect(mocks.begin).toHaveBeenCalledOnce();
    expect(mocks.transactionQueries[0].sql).toContain("set_config");
    expect(mocks.transactionQueries[0].values).toContain("company-alpha");
    expect(kv.put).toHaveBeenCalledOnce();
  });

  it("updates settings within the authenticated tenant transaction and invalidates the cache", async () => {
    const { handlers, kv } = createHarness();

    mocks.transactionRows = [{
      orgId: "company-alpha",
      currency: "EUR",
      fiscalYearStartMonth: 4,
      salesThreshold: "1500.00",
    }];

    const result = await handlers.get("update_company_settings")!({
      currency: "EUR",
      fiscalYearStartMonth: 4,
      salesThreshold: 1500,
    });

    expect(result.structuredContent.orgId).toBe("company-alpha");
    expect(mocks.begin).toHaveBeenCalledOnce();
    expect(mocks.transactionQueries[0].sql).toContain("set_config");
    expect(mocks.transactionQueries[0].values).toContain("company-alpha");
    expect(
      mocks.transactionQueries.some((query) =>
        query.sql.includes("update_company_settings"),
      ),
    ).toBe(true);
    expect(kv.delete).toHaveBeenCalledOnce();
  });

  it("normalizes an invitation email and creates a member invitation", async () => {
    const { handlers } = createHarness();

    const expiresAt = new Date("2027-01-01T00:00:00.000Z");

    mocks.orgAdapter.createInvitation.mockResolvedValue({
      id: "invitation-alpha",
      email: "person@example.com",
      role: "member",
      status: "pending",
      expiresAt,
    });

    const result = await handlers.get("invite_member")!({
      email: "  PERSON@Example.com  ",
    });

    expect(mocks.orgAdapter.findMemberByEmail).toHaveBeenCalledWith({
      email: "person@example.com",
      organizationId: "company-alpha",
    });

    expect(mocks.orgAdapter.createInvitation).toHaveBeenCalledOnce();
    expect(result.structuredContent.email).toBe("person@example.com");
    expect(result.structuredContent.role).toBe("member");
  });

  it("passes the authenticated tenant identity to member removal", async () => {
    const { handlers, identity } = createHarness();

    mocks.removeMember.mockResolvedValue({
      removed: true,
      memberId: "member-beta",
      email: "person@example.com",
      postRemovalErrors: [],
    });

    const result = await handlers.get("remove_member")!({
      memberId: "member-beta",
    });

    expect(mocks.removeMember).toHaveBeenCalledWith(
      expect.objectContaining({
        identity,
        memberId: "member-beta",
      }),
    );

    expect(result.structuredContent.removed).toBe(true);
    expect(result.structuredContent.organizationId).toBe("company-alpha");
  });
});
