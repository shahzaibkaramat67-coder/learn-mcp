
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

import { registerProductTools } from "../src/lib/product-tools";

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

    registerProductTools(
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

describe("product semantic-search tools", () => {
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

                    if (sql.includes("update_product_embeddings")) {
                        return [{ updatedCount: 2 }];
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

    it("registers both product tools without caller-supplied tenant identity", () => {
        const { configs } = createHarness();

        expect([...configs.keys()]).toEqual([
            "update_product_descriptions",
            "search_products",
            "find_products",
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

    it("denies members permission to update product descriptions", async () => {
        const { handlers } = createHarness("member");

        const result = await handlers.get(
            "update_product_descriptions",
        )!({
            products: [
                {
                    productId: "product-1",
                    description: "Cold storage equipment",
                },
            ],
        });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain(
            "Administrator role required",
        );

        expect(mocks.embedTexts).not.toHaveBeenCalled();
        expect(mocks.begin).not.toHaveBeenCalled();
    });

    it("rejects duplicate product IDs before generating embeddings", async () => {
        const { handlers } = createHarness();

        const result = await handlers.get(
            "update_product_descriptions",
        )!({
            products: [
                {
                    productId: "product-1",
                    description: "First description",
                },
                {
                    productId: "product-1",
                    description: "Second description",
                },
            ],
        });

        expect(result.isError).toBe(true);
        expect(result.content[0].text).toContain(
            "Duplicate product IDs",
        );

        expect(mocks.embedTexts).not.toHaveBeenCalled();
        expect(mocks.begin).not.toHaveBeenCalled();
    });

    it("updates product embeddings through the controlled database function", async () => {
        const { handlers } = createHarness();

        const products = [
            {
                productId: "product-1",
                description: "Commercial refrigerator",
            },
            {
                productId: "product-2",
                description: "Industrial freezer",
            },
        ];

        const result = await handlers.get(
            "update_product_descriptions",
        )!({ products });

        expect(mocks.embedTexts).toHaveBeenCalledWith(
            products.map((product) => product.description),
            expect.objectContaining({
                STEP_08_TEST_EMBEDDER: "1",
            }),
        );

        expect(mocks.begin).toHaveBeenCalledOnce();

        const tenantQuery = mocks.transactionQueries.find(
            (query) => query.sql.includes("set_config"),
        );

        expect(tenantQuery?.values).toContain("company-alpha");

        const updateQuery = mocks.transactionQueries.find(
            (query) =>
                query.sql.includes("update_product_embeddings"),
        );

        expect(updateQuery).toBeDefined();
        expect(updateQuery?.values).toContain("company-alpha");

        const productJson = updateQuery?.values.find(
            (value) =>
                typeof value === "string" &&
                value.includes("product-1"),
        );

        expect(productJson).toBeDefined();

        const parsedProducts = JSON.parse(productJson as string);

        expect(parsedProducts).toHaveLength(2);
        expect(parsedProducts[0].product_id).toBe("product-1");
        expect(parsedProducts[0].description).toBe(
            "Commercial refrigerator",
        );
        expect(parsedProducts[0].embedding).toContain("0.25");

        expect(result.structuredContent).toEqual({
            updated: true,
            updatedCount: 2,
            organizationId: "company-alpha",
            productIds: ["product-1", "product-2"],
        });
    });

    it("embeds the search query and searches only the authenticated organization", async () => {
        const { handlers } = createHarness();

        mocks.transactionRows = [
            {
                productId: "product-1",
                productName: "Commercial Refrigerator",
                categoryName: "Appliances",
                description: "Energy-efficient commercial cooling equipment",
                similarity: "0.9234",
            },
        ];

        const result = await handlers.get("search_products")!({
            query: "energy efficient cooling equipment",
            limit: 5,
        });

        expect(mocks.embedText).toHaveBeenCalledWith(
            "energy efficient cooling equipment",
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
            (query) => query.sql.includes("description_embedding"),
        );

        expect(searchQuery).toBeDefined();
        expect(searchQuery?.sql).toContain(
            "WHERE product.org_id = ?",
        );
        expect(searchQuery?.values).toContain("company-alpha");

        expect(result.structuredContent).toEqual({
            query: "energy efficient cooling equipment",
            count: 1,
            results: [
                {
                    productId: "product-1",
                    productName: "Commercial Refrigerator",
                    categoryName: "Appliances",
                    description: "Energy-efficient commercial cooling equipment",
                    similarity: 0.9234,
                },
            ],
        });

        expect(result.content[0].text).toContain(
            "Commercial Refrigerator",
        );
    });

    it("returns a useful message when no products match", async () => {
        const { handlers } = createHarness();

        mocks.transactionRows = [];

        const result = await handlers.get("search_products")!({
            query: "unavailable product",
            limit: 5,
        });

        expect(result.structuredContent.count).toBe(0);
        expect(result.structuredContent.results).toEqual([]);

        expect(result.content[0].text).toContain(
            "No products with searchable descriptions",
        );
    });
});
