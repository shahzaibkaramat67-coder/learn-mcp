
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    begin: vi.fn(),
    embedText: vi.fn(),
    embedTexts: vi.fn(),
    transactionRows: [] as Record<string, unknown>[],
    transactionQueries: [] as {
        sql: string;
        values: unknown[];
    }[],
}));

vi.mock("postgres", () => ({
    default: vi.fn(() => ({
        begin: mocks.begin,
    })),
}));

vi.mock("../src/lib/embeddings", () => ({
    embedText: mocks.embedText,
    embedTexts: mocks.embedTexts,
    EMBEDDING_DIMENSIONS: 1024,
}));

import { registerPolicyTools } from "../src/lib/policy-tools";

type ToolHandler = (args?: any) => Promise<any>;

function createHarness(role: "admin" | "member" = "admin") {
    const handlers = new Map<string, ToolHandler>();
    const configs = new Map<string, any>();

    const server = {
        registerTool: vi.fn(
            (name: string, config: any, handler: ToolHandler) => {
                configs.set(name, config);
                handlers.set(name, handler);
            },
        ),
    };

    const identity = {
        orgId: "company-alpha",
        userId: "user-alpha",
        role,
        tier: "shared" as const,
    };

    registerPolicyTools(
        server,
        "postgres://unit-test",
        identity,
        {
            STEP_08_TEST_EMBEDDER: "1",
        },
    );

    return {
        handlers,
        configs,
        identity,
    };
}

describe("policy semantic-search tools", () => {
    beforeEach(() => {
        mocks.transactionRows = [];
        mocks.transactionQueries = [];

        mocks.embedText.mockReset();
        mocks.embedTexts.mockReset();

        mocks.embedText.mockResolvedValue(
            new Array(1024).fill(0.25),
        );

        mocks.embedTexts.mockImplementation(
            async (texts: string[]) =>
                texts.map(() => new Array(1024).fill(0.25)),
        );

        mocks.begin.mockReset();

        mocks.begin.mockImplementation(async (callback) => {
            const tx = vi.fn(
                async (
                    strings: TemplateStringsArray,
                    ...values: unknown[]
                ) => {
                    const sql = strings.join("?");

                    mocks.transactionQueries.push({
                        sql,
                        values,
                    });

                    if (sql.includes("set_config")) {
                        return [];
                    }

                    if (sql.includes("add_policy_document")) {
                        return [{ insertedCount: 2 }];
                    }

                    return mocks.transactionRows;
                },
            );

            Object.assign(tx, {
                json: vi.fn((value: unknown) => JSON.stringify(value)),
            });

            return callback(tx);
        });
    });

    it("registers both policy tools without caller-supplied tenant identity", () => {
        const { configs } = createHarness();

        expect([...configs.keys()]).toEqual([
            "add_policy_document",
            "search_policies",
            "search_sales_policy",
        ]);

        for (const name of configs.keys()) {
            const fields = Object.keys(
                configs.get(name).inputSchema.shape,
            );

            expect(fields).not.toContain("orgId");
            expect(fields).not.toContain("companyId");
            expect(fields).not.toContain("userId");
        }
    });

    it("denies members permission to add policy documents", async () => {
        const { handlers } = createHarness("member");

        const result = await handlers.get("add_policy_document")!({
            documentId: "policy-1",
            title: "Returns Policy",
            content: "Products may be returned within 30 days.",
        });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain(
            "Administrator role required",
        );

        expect(mocks.embedTexts).not.toHaveBeenCalled();
        expect(mocks.begin).not.toHaveBeenCalled();
    });

    it("rejects policy content containing only whitespace", async () => {
        const { handlers } = createHarness();

        const result = await handlers.get("add_policy_document")!({
            documentId: "policy-1",
            title: "Returns Policy",
            content: "   \n   ",
        });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain(
            "readable text",
        );

        expect(mocks.embedTexts).not.toHaveBeenCalled();
        expect(mocks.begin).not.toHaveBeenCalled();
    });

    it("splits long policy content and saves passages through the controlled database function", async () => {
        const { handlers } = createHarness();

        const longContent = "A".repeat(1201);

        const result = await handlers.get("add_policy_document")!({
            documentId: "policy-1",
            title: "Storage Policy",
            content: longContent,
        });

        expect(mocks.embedTexts).toHaveBeenCalledOnce();

        const passages = mocks.embedTexts.mock.calls[0][0];

        expect(passages).toHaveLength(2);
        expect(passages[0]).toHaveLength(1200);
        expect(passages[1]).toHaveLength(1);

        expect(mocks.begin).toHaveBeenCalledOnce();

        const tenantQuery = mocks.transactionQueries.find(
            (query) => query.sql.includes("set_config"),
        );

        expect(tenantQuery?.values).toContain("company-alpha");

        const insertQuery = mocks.transactionQueries.find(
            (query) => query.sql.includes("add_policy_document"),
        );

        expect(insertQuery).toBeDefined();
        expect(insertQuery?.values).toContain("company-alpha");
        expect(insertQuery?.values).toContain("policy-1");
        expect(insertQuery?.values).toContain("Storage Policy");

        const passageJson = insertQuery?.values.find(
            (value) =>
                typeof value === "string" &&
                value.includes('"line":1'),
        );

        expect(passageJson).toBeDefined();

        const parsedPassages = JSON.parse(passageJson as string);

        expect(parsedPassages).toHaveLength(2);
        expect(parsedPassages[0].line).toBe(1);
        expect(parsedPassages[0].content).toHaveLength(1200);
        expect(parsedPassages[0].embedding).toContain("0.25");
        expect(parsedPassages[1].line).toBe(2);

        expect(result.structuredContent).toEqual({
            saved: true,
            documentId: "policy-1",
            title: "Storage Policy",
            passageCount: 2,
            organizationId: "company-alpha",
        });
    });

    it("allows members to search only their authenticated organization's policies", async () => {
        const { handlers } = createHarness("member");

        mocks.transactionRows = [
            {
                documentId: "policy-1",
                title: "Returns Policy",
                line: 1,
                content: "Products may be returned within 30 days.",
                similarity: "0.9125",
            },
        ];

        const result = await handlers.get("search_policies")!({
            query: "What is the return period?",
            limit: 5,
        });

        expect(mocks.embedText).toHaveBeenCalledWith(
            "What is the return period?",
            expect.objectContaining({
                STEP_08_TEST_EMBEDDER: "1",
            }),
        );

        expect(mocks.begin).toHaveBeenCalledOnce();

        const tenantQuery = mocks.transactionQueries.find(
            (query) => query.sql.includes("set_config"),
        );

        expect(tenantQuery?.values).toContain("company-alpha");

        const searchQuery = mocks.transactionQueries.find(
            (query) =>
                query.sql.includes("policy_passages") &&
                query.sql.includes("ORDER BY"),
        );

        expect(searchQuery).toBeDefined();
        expect(searchQuery?.sql).toContain(
            "WHERE passage.org_id = ?",
        );
        expect(searchQuery?.values).toContain("company-alpha");

        expect(result.structuredContent).toEqual({
            query: "What is the return period?",
            count: 1,
            results: [
                {
                    documentId: "policy-1",
                    title: "Returns Policy",
                    line: 1,
                    content: "Products may be returned within 30 days.",
                    similarity: 0.9125,
                },
            ],
            abstained: false,
            threshold: 0.7,
            bestSimilarity: 0.9125,
        });

        expect(result.content[0].text).toContain("Returns Policy");
    });

    it("supports the search_sales_policy alias", async () => {
        const { handlers } = createHarness();

        mocks.transactionRows = [
            {
                documentId: "policy-1",
                title: "Returns Policy",
                line: 1,
                content: "Products may be returned within 30 days.",
                similarity: "0.9125",
            },
        ];

        const result = await handlers.get("search_sales_policy")!({
            query: "What is the return period?",
        });

        expect(result.structuredContent.abstained).toBe(false);
        expect(result.structuredContent.count).toBe(1);
        expect(result.structuredContent.bestSimilarity).toBe(0.9125);
    });

    it("abstains when the best policy match is below the similarity threshold", async () => {
        const { handlers } = createHarness();

        mocks.transactionRows = [
            {
                documentId: "policy-2",
                title: "Unrelated Policy",
                line: 1,
                content: "This passage is not relevant to the question.",
                similarity: "0.45",
            },
        ];

        const result = await handlers.get("search_policies")!({
            query: "What is the return period?",
        });

        expect(result.structuredContent.count).toBe(0);
        expect(result.structuredContent.results).toEqual([]);
        expect(result.structuredContent.abstained).toBe(true);
        expect(result.structuredContent.threshold).toBe(0.7);
        expect(result.structuredContent.bestSimilarity).toBe(0.45);

        expect(result.content[0].text).toContain(
            "Abstaining rather than providing an unsupported answer",
        );
    });

    it("returns a useful message when no policy documents match", async () => {
        const { handlers } = createHarness();

        mocks.transactionRows = [];

        const result = await handlers.get("search_policies")!({
            query: "unavailable policy",
            limit: 5,
        });

        expect(result.structuredContent.count).toBe(0);
        expect(result.structuredContent.results).toEqual([]);
        expect(result.structuredContent.abstained).toBe(true);
        expect(result.structuredContent.threshold).toBe(0.7);
        expect(result.structuredContent.bestSimilarity).toBeNull();

        expect(result.content[0].text).toContain(
            "Abstaining rather than providing an unsupported answer",
        );
        expect(result.content[0].text).toContain(
            "No policy passages were found",
        );
    });
});
