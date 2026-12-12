
import postgres from "postgres";
import { z } from "zod";
import { embedText, embedTexts } from "./embeddings";
import {
  formatVector,
  requireAdmin,
  withTenantTransaction,
} from "./semantic-helpers";
import type { TenantContext } from "./tenant-context";
import type { EmbeddingEnvironment } from "./embeddings";

const MAX_PRODUCTS_PER_BATCH = 50;
const MAX_DESCRIPTION_LENGTH = 5_000;

type ProductMatch = {
  productId: string;
  productName: string;
  categoryName: string;
  description: string;
  similarity: number;
};

function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

export function registerProductTools(
  server: any,
  databaseUrl: string,
  identity: TenantContext,
  embeddingEnv: EmbeddingEnvironment,
) {
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
  });

  const originalRegisterTool = server.registerTool.bind(server);

  const registeringServer = {
    registerTool(name: string, config: any, handler: any) {
      originalRegisterTool(name, config, handler);

      if (name === "search_products") {
        originalRegisterTool("find_products", config, handler);
      }
    },
  };

  // TOOL: Generate and save product description embeddings.
  registeringServer.registerTool(
    "update_product_descriptions",
    {
      title: "Update Product Descriptions",
      description:
        "Generate semantic embeddings for product descriptions and save them for the authenticated company. Administrators only. Every product must belong to the authenticated organization.",
      inputSchema: z.object({
        products: z
          .array(
            z.object({
              productId: z.string().trim().min(1).max(200),
              description: z
                .string()
                .trim()
                .min(1)
                .max(MAX_DESCRIPTION_LENGTH),
            }),
          )
          .min(1)
          .max(MAX_PRODUCTS_PER_BATCH),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({
      products,
    }: {
      products: {
        productId: string;
        description: string;
      }[];
    }) => {
      try {
        requireAdmin(identity);
      } catch {
        return toolError(
          "Permission denied. Administrator role required.",
        );
      }

      try {
        const productIds = products.map(
          (product) => product.productId,
        );

        if (new Set(productIds).size !== productIds.length) {
          return toolError(
            "Duplicate product IDs are not allowed.",
          );
        }

        const descriptions = products.map(
          (product) => product.description,
        );

        const embeddings = await embedTexts(
          descriptions,
          embeddingEnv,
        );

        const productData = products.map((product, index) => ({
          product_id: product.productId,
          description: product.description,
          embedding: formatVector(embeddings[index]),
        }));

        const updatedCount = await withTenantTransaction(
          sql,
          identity.orgId,
          async (tx) => {
            const rows = await tx`
              SELECT public.update_product_embeddings(
                ${identity.orgId}::text,
               ${tx.json(productData)}
              ) AS "updatedCount"
            `;

            return Number(rows[0]?.updatedCount ?? 0);
          },
        );

        return {
          content: [
            {
              type: "text" as const,
              text: [
                "Product descriptions and embeddings updated successfully.",
                `Products updated: ${updatedCount}`,
                `Organization ID: ${identity.orgId}`,
              ].join("\n"),
            },
          ],
          structuredContent: {
            updated: true,
            updatedCount,
            organizationId: identity.orgId,
            productIds,
          },
        };
      } catch (error) {
        console.error(
          "Unable to update product embeddings:",
          error,
        );

        return toolError(
          "Unable to update product descriptions. Check product IDs and embedding configuration.",
        );
      }
    },
  );

  // TOOL: Search products using semantic similarity.
  registeringServer.registerTool(
    "search_products",
    {
      title: "Search Products",
      description:
        "Find products belonging to the authenticated company using semantic similarity between the search query and product descriptions.",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(2_000),
        limit: z.number().int().min(1).max(20).default(5),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({
      query,
      limit,
    }: {
      query: string;
      limit: number;
    }) => {
      try {
        const embedding = await embedText(
          query,
          embeddingEnv,
        );

        const vector = formatVector(embedding);

        const results = await withTenantTransaction(
          sql,
          identity.orgId,
          async (tx) => {
            return tx`
              SELECT
                product.product_id AS "productId",
                product.product_name AS "productName",
                category.category_name AS "categoryName",
                product.description,
                (
                  1 - (
                    product.description_embedding
                    <=>
                    ${vector}::public.vector(1024)
                  )
                )::float8 AS similarity
              FROM public.products AS product
              INNER JOIN public.categories AS category
                ON category.org_id = product.org_id
                AND category.category_id = product.category_id
              WHERE product.org_id = ${identity.orgId}
                AND product.description_embedding IS NOT NULL
              ORDER BY
                product.description_embedding
                <=>
                ${vector}::public.vector(1024)
              LIMIT ${limit}
            `;
          },
        );

        const matches: ProductMatch[] = results.map(
          (row: ProductMatch): ProductMatch => ({
            productId: row.productId,
            productName: row.productName,
            categoryName: row.categoryName,
            description: row.description,
            similarity: Number(row.similarity),
          }),
        );

        return {
          content: [
            {
              type: "text" as const,
              text: matches.length
                ? [
                  `Found ${matches.length} relevant product(s).`,
                  "",
                  ...matches.map(
                    (match: ProductMatch, index: number) =>
                      [
                        `${index + 1}. ${match.productName}`,
                        `Product ID: ${match.productId}`,
                        `Category: ${match.categoryName}`,
                        `Similarity: ${match.similarity.toFixed(4)}`,
                        `Description: ${match.description}`,
                      ].join("\n"),
                  ),
                ].join("\n\n")
                : "No products with searchable descriptions were found for this company.",
            },
          ],
          structuredContent: {
            query,
            count: matches.length,
            results: matches,
          },
        };
      } catch (error) {
        console.error("Unable to search products:", error);

        return toolError(
          "Unable to search products. Check the embedding and database configuration.",
        );
      }
    },
  );
}
