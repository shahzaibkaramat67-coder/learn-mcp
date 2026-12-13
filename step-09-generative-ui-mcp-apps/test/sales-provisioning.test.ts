
import { beforeEach, describe, expect, it, vi } from "vitest";

const postgresState = vi.hoisted(() => ({
  begin: vi.fn(),
  end: vi.fn(async () => {}),
  mismatchOrgId: null as string | null,
  transactions: [] as string[][],
}));

vi.mock("postgres", () => ({
  default: vi.fn(() => ({
    begin: postgresState.begin,
    end: postgresState.end,
  })),
}));

import { provisionCompanySalesData } from "../src/lib/sales-provisioning";

describe("sales provisioning tenant context", () => {
  beforeEach(() => {
    postgresState.begin.mockReset();
    postgresState.end.mockClear();
    postgresState.mismatchOrgId = null;
    postgresState.transactions = [];

    postgresState.begin.mockImplementation(
      async (
        callback: (
          tx: (strings: TemplateStringsArray) => Promise<unknown[]>
        ) => Promise<unknown>,
      ) => {
        const queries: string[] = [];
        postgresState.transactions.push(queries);

        const tx = vi.fn(async (strings: TemplateStringsArray) => {
          const sqlText = strings.join("");
          queries.push(sqlText);

          if (
            sqlText.includes("provision_company_sales_data") &&
            postgresState.mismatchOrgId
          ) {
            throw new Error(
              "Company sales provisioning tenant context mismatch.",
            );
          }

          return [];
        });

        return callback(tx);
      },
    );
  });

  it("sets tenant context before provisioning in the same transaction", async () => {
    await expect(
      provisionCompanySalesData(
        "postgres://shared-test",
        "company-alpha",
      ),
    ).resolves.toBeUndefined();

    expect(postgresState.begin).toHaveBeenCalledOnce();
    expect(postgresState.transactions).toHaveLength(1);

    const queries = postgresState.transactions[0];

    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain("set_config");
    expect(queries[0]).toContain("app.current_org_id");
    expect(queries[1]).toContain("provision_company_sales_data");

    expect(postgresState.end).toHaveBeenCalledOnce();
  });

  it("rejects a mismatched tenant context and closes the connection", async () => {
    postgresState.mismatchOrgId = "company-beta";

    await expect(
      provisionCompanySalesData(
        "postgres://shared-test",
        "company-alpha",
      ),
    ).rejects.toThrow(
      "Company sales provisioning tenant context mismatch.",
    );

    expect(postgresState.transactions).toHaveLength(1);

    const queries = postgresState.transactions[0];

    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain("set_config");
    expect(queries[1]).toContain("provision_company_sales_data");

    expect(postgresState.end).toHaveBeenCalledOnce();
  });
});
