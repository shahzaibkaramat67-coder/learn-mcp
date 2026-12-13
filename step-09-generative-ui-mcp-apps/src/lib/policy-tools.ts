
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

const MAX_DOCUMENT_LENGTH = 100_000;
const MAX_PASSAGE_LENGTH = 1_200;
const DEFAULT_SIMILARITY_THRESHOLD = 0.70;

type PolicyMatch = {
  documentId: string;
  title: string;
  line: number;
  content: string;
  similarity: number;
};

function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

function splitIntoPassages(content: string): string[] {
  const passages: string[] = [];
  let current = "";

  for (const sourceLine of content.split(/\r?\n/)) {
    const line = sourceLine.trim();

    if (!line) continue;

    if (line.length > MAX_PASSAGE_LENGTH) {
      if (current) {
        passages.push(current);
        current = "";
      }

      for (let i = 0; i < line.length; i += MAX_PASSAGE_LENGTH) {
        passages.push(line.slice(i, i + MAX_PASSAGE_LENGTH));
      }

      continue;
    }

    const combined = current ? `${current}\n${line}` : line;

    if (combined.length > MAX_PASSAGE_LENGTH) {
      if (current) passages.push(current);
      current = line;
    } else {
      current = combined;
    }
  }

  if (current) passages.push(current);

  return passages;
}

export function registerPolicyTools(
  server: any,
  databaseUrl: string,
  identity: TenantContext,
  embeddingEnv: EmbeddingEnvironment,
) {
  const sql = postgres(databaseUrl, {
    max: 1,
    prepare: false,
  });

  // Register compatibility aliases while preserving original tool names.
  const originalRegisterTool = server.registerTool.bind(server);

  const registeringServer = {
    registerTool(name: string, config: any, handler: any) {
      originalRegisterTool(name, config, handler);

      if (name === "search_policies") {
        originalRegisterTool("search_sales_policy", config, handler);
      }
    },
  };

  // Server-controlled similarity threshold.
  const configuredThreshold = Number(
    embeddingEnv.POLICY_SIMILARITY_THRESHOLD ??
    String(DEFAULT_SIMILARITY_THRESHOLD),
  );

  const similarityThreshold =
    Number.isFinite(configuredThreshold) &&
      configuredThreshold >= 0 &&
      configuredThreshold <= 1
      ? configuredThreshold
      : DEFAULT_SIMILARITY_THRESHOLD;

  // TOOL: Add or replace a policy document.
  registeringServer.registerTool(
    "add_policy_document",
    {
      title: "Add Policy Document",
      description:
        "Add a policy document to the authenticated company and generate searchable semantic embeddings. Existing documents with the same document ID are replaced. Administrators only.",
      inputSchema: z.object({
        documentId: z.string().trim().min(1).max(200).optional(),
        title: z.string().trim().min(1).max(300),
        content: z.string().trim().min(1).max(MAX_DOCUMENT_LENGTH),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({
      documentId,
      title,
      content,
    }: {
      documentId?: string;
      title: string;
      content: string;
    }) => {
      try {
        requireAdmin(identity);
      } catch {
        return toolError(
          "Permission denied. Administrator role required.",
        );
      }

      try {
        const passages = splitIntoPassages(content);

        if (passages.length === 0) {
          return toolError(
            "The policy document must contain readable text.",
          );
        }

        const embeddings = await embedTexts(passages, embeddingEnv);

        const documentIdentifier =
          documentId ?? crypto.randomUUID();

        const passageData = passages.map((passage, index) => ({
          line: index + 1,
          content: passage,
          embedding: formatVector(embeddings[index]),
        }));

        const insertedCount = await withTenantTransaction(
          sql,
          identity.orgId,
          async (tx) => {
            const rows = await tx`
              SELECT public.add_policy_document(
                ${identity.orgId}::text,
                ${documentIdentifier}::text,
                ${title}::text,
                ${tx.json(passageData)}
              ) AS "insertedCount"
            `;

            return Number(rows[0]?.insertedCount ?? 0);
          },
        );

        return {
          content: [
            {
              type: "text" as const,
              text: [
                "Policy document saved successfully.",
                `Title: ${title}`,
                `Document ID: ${documentIdentifier}`,
                `Passages indexed: ${insertedCount}`,
              ].join("\n"),
            },
          ],
          structuredContent: {
            saved: true,
            documentId: documentIdentifier,
            title,
            passageCount: insertedCount,
            organizationId: identity.orgId,
          },
        };
      } catch (error) {
        console.error("Unable to save policy document:", error);

        return toolError(
          "Unable to save the policy document. Check the document and embedding configuration.",
        );
      }
    },
  );

  // TOOL: Search policy documents using semantic similarity.
  registeringServer.registerTool(
    "search_policies",
    {
      title: "Search Company Policies",
      description:
        "Search policy documents belonging to the authenticated company using semantic similarity. Returns up to three passages with document IDs, passage numbers and similarity scores. Abstains when the best result is below the configured similarity threshold. Available to company members.",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(2_000),
        limit: z.number().int().min(1).max(3).default(3),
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
        const embedding = await embedText(query, embeddingEnv);
        const searchLimit = Math.min(limit, 3);
        const vector = formatVector(embedding);

        const results = await withTenantTransaction(
          sql,
          identity.orgId,
          async (tx) => {
            return tx`
              SELECT
                document.document_id AS "documentId",
                document.title,
                passage.line,
                passage.content,
                (
                  1 - (
                    passage.embedding
                    <=>
                    ${vector}::public.vector(1024)
                  )
                )::float8 AS similarity
              FROM public.policy_passages AS passage
              INNER JOIN public.policy_documents AS document
                ON document.org_id = passage.org_id
                AND document.document_id = passage.document_id
              WHERE passage.org_id = ${identity.orgId}
              ORDER BY
                passage.embedding
                <=>
                ${vector}::public.vector(1024)
              LIMIT ${searchLimit}
            `;
          },
        );

        const matches: PolicyMatch[] = results.map(
          (row: PolicyMatch): PolicyMatch => ({
            documentId: row.documentId,
            title: row.title,
            line: Number(row.line),
            content: row.content,
            similarity: Number(row.similarity),
          }),
        );

        // The first result is the highest-ranked passage.
        const bestSimilarity = matches[0]?.similarity ?? null;

        // Abstain when no result exists or the best result is too weak.
        const abstained =
          bestSimilarity === null ||
          bestSimilarity < similarityThreshold;

        // Never return weak policy passages as citations.
        const acceptedMatches = abstained ? [] : matches;

        return {
          content: [
            {
              type: "text" as const,
              text: abstained
                ? [
                  "I could not find a sufficiently relevant policy passage.",
                  "Abstaining rather than providing an unsupported answer.",
                  `Similarity threshold: ${similarityThreshold.toFixed(2)}`,
                  bestSimilarity !== null
                    ? `Best similarity: ${bestSimilarity.toFixed(4)}`
                    : "No policy passages were found.",
                ].join("\n")
                : [
                  `Found ${acceptedMatches.length} relevant policy passage(s).`,
                  "",
                  ...acceptedMatches.map(
                    (match: PolicyMatch, index: number) =>
                      [
                        `${index + 1}. ${match.title}`,
                        `Document ID: ${match.documentId}`,
                        `Passage: ${match.line}`,
                        `Similarity: ${match.similarity.toFixed(4)}`,
                        match.content,
                      ].join("\n"),
                  ),
                ].join("\n\n"),
            },
          ],
          structuredContent: {
            query,
            count: acceptedMatches.length,
            results: acceptedMatches,
            abstained,
            threshold: similarityThreshold,
            bestSimilarity,
          },
        };
      } catch (error) {
        console.error("Unable to search policies:", error);

        return toolError(
          "Unable to search company policies. Check the embedding and database configuration.",
        );
      }
    },
  );
}
