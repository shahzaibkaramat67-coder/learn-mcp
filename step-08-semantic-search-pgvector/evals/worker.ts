
import postgres from "postgres";
import { embedText, embedTexts } from "../src/lib/embeddings";
import {
  formatVector,
  withTenantTransaction,
} from "../src/lib/semantic-helpers";
import { resolveTenantRoute } from "../src/lib/tenant-router";
import { selectTenantDatabase } from "../src/lib/tenant-database";

interface EvaluationQuestion {
  id: string;
  query: string;
  expected:
  | "abstain"
  | {
    documentId: string;
    line: number;
  };
}

interface EvaluationDocument {
  documentId: string;
  title: string;
  content: string;
}

interface EvaluationTenant {
  orgId: string;
  questions: EvaluationQuestion[];
  documents?: EvaluationDocument[];
}

interface EvaluationDataset {
  version: number;
  tenants: Record<string, EvaluationTenant>;
}

interface Env {
  HYPERDRIVE: {
    connectionString: string;
  };
  HYPERDRIVE_ENTERPRISE: {
    connectionString: string;
  };
  AI: {
    run(
      model: string,
      inputs: { text: string[] },
    ): Promise<unknown>;
  };
  POLICY_SIMILARITY_THRESHOLD: string;
  EVAL_SECRET: string;
}

interface SearchResult {
  documentId: string;
  line: number;
  similarity: number;
}

const APPROVED_SEED: Record<
  string,
  {
    orgId: string;
    documentIds: string[];
  }
> = {
  shared: {
    orgId: "9iZxwsJT9ulPsIYUJYIp486xRp20sw8Z",
    documentIds: [
      "eval-shared-discounts-v1",
      "eval-shared-returns-v1",
      "eval-shared-credit-v1",
    ],
  },
  enterprise: {
    orgId: "bAq7zU11Vw31pw6C0OCZ3ofAYh3SLDp0",
    documentIds: [
      "eval-enterprise-discounts-v1",
      "eval-enterprise-returns-v1",
      "eval-enterprise-credit-v1",
    ],
  },
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function splitIntoPassages(content: string): string[] {
  const passages: string[] = [];

  for (const rawLine of content.split("\n")) {
    let line = rawLine.trim();

    if (!line) {
      continue;
    }

    if (line.length > 1200) {
      while (line.length > 1200) {
        passages.push(line.slice(0, 1200));
        line = line.slice(1200);
      }
    }

    if (!line) {
      continue;
    }

    const lastIndex = passages.length - 1;

    if (
      lastIndex >= 0 &&
      passages[lastIndex].length + line.length + 1 <= 1200
    ) {
      passages[lastIndex] += `\n${line}`;
    } else {
      passages.push(line);
    }
  }

  return passages;
}

async function seedDataset(
  dataset: EvaluationDataset,
  env: Env,
): Promise<Response> {
  const entries = Object.entries(dataset.tenants);

  if (entries.length !== 2) {
    return json(
      { error: "Exactly the two approved tenants are required." },
      400,
    );
  }

  // Validate the complete seed scope before opening database connections.
  for (const [name, tenant] of entries) {
    const approved = APPROVED_SEED[name];

    if (
      !approved ||
      tenant.orgId !== approved.orgId ||
      !Array.isArray(tenant.documents) ||
      tenant.documents.length !== 3
    ) {
      return json(
        { error: "Seed dataset does not match the approved tenant scope." },
        400,
      );
    }

    const suppliedIds = tenant.documents.map(
      (document) => document.documentId,
    );

    if (
      [...suppliedIds].sort().join("|") !==
      [...approved.documentIds].sort().join("|")
    ) {
      return json(
        { error: `Document IDs for ${name} do not match the approved scope.` },
        400,
      );
    }

    for (const document of tenant.documents) {
      if (
        !document.title?.trim() ||
        !document.content?.trim() ||
        document.content.length > 100000
      ) {
        return json(
          { error: `Invalid document content for ${document.documentId}.` },
          400,
        );
      }
    }
  }

  const connections: Array<{
    name: string;
    orgId: string;
    documents: EvaluationDocument[];
    sql: ReturnType<typeof postgres>;
  }> = [];

  try {
    // Resolve both tenants and check all six IDs before performing any writes.
    for (const [name, tenant] of entries) {
      const route = await resolveTenantRoute(
        env.HYPERDRIVE.connectionString,
        tenant.orgId,
      );

      const binding = selectTenantDatabase(
        route.databaseBindingName,
        env,
      );

      const sql = postgres(binding.connectionString, {
        max: 1,
        prepare: false,
      });

      connections.push({
        name,
        orgId: tenant.orgId,
        documents: tenant.documents!,
        sql,
      });

      const documentIds = tenant.documents!.map(
        (document) => document.documentId,
      );

      const existing = (await withTenantTransaction(
        sql,
        tenant.orgId,
        (tx) => tx`
          SELECT document_id
          FROM public.policy_documents
          WHERE org_id = ${tenant.orgId}
            AND document_id IN ${tx(documentIds)}
        `,
      )) as Array<{ document_id: string }>;

      if (existing.length > 0) {
        const existingDocumentIds = existing.map(
          (row) => row.document_id,
        );

        return json(
          {
            error:
              "Seed stopped. Existing approved document IDs were found. No documents were written.",
            tenant: name,
            existingDocumentIds,
          },
          409,
        );
      }
    }

    // Generate every embedding before beginning database writes.
    const prepared: Array<{
      tenant: string;
      orgId: string;
      sql: ReturnType<typeof postgres>;
      documentId: string;
      title: string;
      passageData: Array<{
        line: number;
        content: string;
        embedding: string;
      }>;
    }> = [];

    for (const connection of connections) {
      for (const document of connection.documents) {
        const passages = splitIntoPassages(document.content);

        if (passages.length === 0) {
          throw new Error(
            `Document ${document.documentId} produced no passages.`,
          );
        }

        const embeddings = await embedTexts(passages, env);

        const passageData = passages.map((content, index) => ({
          line: index + 1,
          content,
          embedding: formatVector(embeddings[index]),
        }));

        prepared.push({
          tenant: connection.name,
          orgId: connection.orgId,
          sql: connection.sql,
          documentId: document.documentId,
          title: document.title,
          passageData,
        });
      }
    }

    const inserted: Array<{
      tenant: string;
      documentId: string;
      passageCount: number;
    }> = [];

    // Each tenant's three documents are inserted in one transaction.
    for (const connection of connections) {
      const tenantDocuments = prepared.filter(
        (item) => item.tenant === connection.name,
      );

      await withTenantTransaction(
        connection.sql,
        connection.orgId,
        async (tx) => {
          for (const document of tenantDocuments) {
            const rows = await tx`
              SELECT public.add_policy_document(
                ${document.orgId}::text,
                ${document.documentId}::text,
                ${document.title}::text,
                ${tx.json(document.passageData)}
              ) AS "insertedCount"
            `;

            const insertedCount = Number(
              rows[0]?.insertedCount ?? 0,
            );

            if (insertedCount !== document.passageData.length) {
              throw new Error(
                `Unexpected passage count for ${document.documentId}.`,
              );
            }

            inserted.push({
              tenant: document.tenant,
              documentId: document.documentId,
              passageCount: insertedCount,
            });
          }
        },
      );
    }

    return json({
      seeded: true,
      totalDocuments: inserted.length,
      totalPassages: inserted.reduce(
        (sum, item) => sum + item.passageCount,
        0,
      ),
      documents: inserted,
    });
  } catch (error) {
    console.error("Retrieval seed failed:", error);

    return json(
      {
        error: "Seed operation failed. Check local evaluator logs.",
      },
      500,
    );
  } finally {
    await Promise.all(
      connections.map((connection) => connection.sql.end()),
    );
  }
}

async function evaluateDataset(
  dataset: EvaluationDataset,
  env: Env,
): Promise<Response> {
  const configuredThreshold = Number(
    env.POLICY_SIMILARITY_THRESHOLD ?? "0.70",
  );

  const threshold =
    Number.isFinite(configuredThreshold) &&
      configuredThreshold >= 0 &&
      configuredThreshold <= 1
      ? configuredThreshold
      : 0.70;

  const tenantReports: Record<string, unknown> = {};

  try {
    for (const [tenantName, tenant] of Object.entries(dataset.tenants)) {
      const route = await resolveTenantRoute(
        env.HYPERDRIVE.connectionString,
        tenant.orgId,
      );

      const binding = selectTenantDatabase(
        route.databaseBindingName,
        env,
      );

      const sql = postgres(binding.connectionString, {
        max: 1,
        prepare: false,
      });

      try {
        const questionReports: Array<{
          id: string;
          query: string;
          expectedAbstain: boolean;
          abstained: boolean;
          abstentionCorrect: boolean;
          foundInTopThree: boolean;
          bestSimilarity: number | null;
          results: Array<{
            documentId: string;
            line: number;
            similarity: number;
          }>;
        }> = [];

        for (const question of tenant.questions) {
          const embedding = await embedText(question.query, env);
          const vector = formatVector(embedding);

          const results = await withTenantTransaction(
            sql,
            tenant.orgId,
            async (tx) => tx`
              SELECT
                document.document_id AS "documentId",
                passage.line,
                (
                  1 - (
                    passage.embedding
                    <=> ${vector}::public.vector(1024)
                  )
                )::float8 AS similarity
              FROM public.policy_passages AS passage
              INNER JOIN public.policy_documents AS document
                ON document.org_id = passage.org_id
                AND document.document_id = passage.document_id
              WHERE passage.org_id = ${tenant.orgId}
              ORDER BY passage.embedding
                <=> ${vector}::public.vector(1024)
              LIMIT 3
            `,
          ) as SearchResult[];

          const matches = results.map((result) => ({
            documentId: result.documentId,
            line: Number(result.line),
            similarity: Number(result.similarity),
          }));

          const bestSimilarity = matches[0]?.similarity ?? null;

          const abstained =
            bestSimilarity === null || bestSimilarity < threshold;

          const expectedAbstain = question.expected === "abstain";

          let foundInTopThree = false;

          if (typeof question.expected !== "string") {
            const expectedDocumentId = question.expected.documentId;
            const expectedLine = question.expected.line;

            foundInTopThree = matches.some((match) => {
              return (
                match.documentId === expectedDocumentId &&
                match.line === expectedLine
              );
            });
          }

          questionReports.push({
            id: question.id,
            query: question.query,
            expectedAbstain,
            abstained,
            abstentionCorrect: expectedAbstain === abstained,
            foundInTopThree,
            bestSimilarity,
            results: matches,
          });
        }

        const answerable = questionReports.filter(
          (item) => !item.expectedAbstain,
        );

        const answeredQuestions = answerable.filter(
          (item) => !item.abstained,
        );

        const abstentionQuestions = questionReports.filter(
          (item) => item.expectedAbstain,
        );

        tenantReports[tenantName] = {
          tier: route.tier,
          totalQuestions: questionReports.length,
          answerableQuestions: answerable.length,
          answeredQuestions: answeredQuestions.length,
          topThreeHits: answerable.filter(
            (item) => item.foundInTopThree,
          ).length,
          abstentionQuestions: abstentionQuestions.length,
          correctAbstentions: abstentionQuestions.filter(
            (item) => item.abstentionCorrect,
          ).length,
          questions: questionReports,
        };
      } finally {
        await sql.end();
      }
    }
  } catch (error) {
    console.error("Retrieval evaluation failed:", error);

    return json(
      {
        error: "Retrieval evaluation failed. Check evaluator logs.",
      },
      500,
    );
  }

  const reports = Object.values(tenantReports) as Array<{
    totalQuestions: number;
    answerableQuestions: number;
    answeredQuestions: number;
    topThreeHits: number;
    abstentionQuestions: number;
    correctAbstentions: number;
  }>;

  const totalQuestions = reports.reduce(
    (sum, report) => sum + report.totalQuestions,
    0,
  );

  const answerableQuestions = reports.reduce(
    (sum, report) => sum + report.answerableQuestions,
    0,
  );

  const answeredQuestions = reports.reduce(
    (sum, report) => sum + report.answeredQuestions,
    0,
  );

  const topThreeHits = reports.reduce(
    (sum, report) => sum + report.topThreeHits,
    0,
  );

  const abstentionQuestions = reports.reduce(
    (sum, report) => sum + report.abstentionQuestions,
    0,
  );

  const correctAbstentions = reports.reduce(
    (sum, report) => sum + report.correctAbstentions,
    0,
  );

  const passed =
    topThreeHits === answerableQuestions &&
    answeredQuestions === answerableQuestions &&
    correctAbstentions === abstentionQuestions;

  return json(
    {
      passed,
      threshold,
      totalQuestions,
      answerableQuestions,
      answeredQuestions,
      topThreeHits,
      abstentionQuestions,
      correctAbstentions,
      tenants: tenantReports,
    },
    passed ? 200 : 422,
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST") {
      return json({ error: "POST required." }, 405);
    }

    if (!env.EVAL_SECRET) {
      return json(
        { error: "Evaluator secret is not configured." },
        500,
      );
    }

    if (
      request.headers.get("Authorization") !==
      `Bearer ${env.EVAL_SECRET}`
    ) {
      return json({ error: "Unauthorized." }, 401);
    }

    let dataset: EvaluationDataset;

    try {
      dataset = (await request.json()) as EvaluationDataset;
    } catch {
      return json({ error: "Invalid JSON request body." }, 400);
    }

    if (
      dataset.version !== 1 ||
      !dataset.tenants ||
      typeof dataset.tenants !== "object" ||
      Array.isArray(dataset.tenants)
    ) {
      return json({ error: "Invalid evaluation dataset." }, 400);
    }

    const path = new URL(request.url).pathname;

    if (path === "/seed") {
      return seedDataset(dataset, env);
    }

    if (path !== "/") {
      return json({ error: "Unknown endpoint." }, 404);
    }

    for (const tenant of Object.values(dataset.tenants)) {
      if (!Array.isArray(tenant.questions)) {
        return json(
          { error: "Evaluation questions are missing." },
          400,
        );
      }
    }

    return evaluateDataset(dataset, env);
  },
};
