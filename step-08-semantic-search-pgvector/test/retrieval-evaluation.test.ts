import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { embedText, embedTexts } from "../src/lib/embeddings";

const MAX_PASSAGE_LENGTH = 1200;
const CI_SIMILARITY_THRESHOLD = 0.30;

interface EvaluationDocument {
  documentId: string;
  title: string;
  content: string;
}

interface ExpectedResult {
  documentId: string;
  line: number;
}

interface EvaluationQuestion {
  id: string;
  query: string;
  expected: ExpectedResult | "abstain";
}

interface EvaluationTenant {
  orgId: string;
  documents: EvaluationDocument[];
  questions: EvaluationQuestion[];
}

interface EvaluationDataset {
  version: number;
  description: string;
  tenants: Record<string, EvaluationTenant>;
}

interface Passage {
  documentId: string;
  content: string;
}

interface SearchResult {
  documentId: string;
  similarity: number;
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

describe("retrieval evaluation CI", () => {
  it("finds expected documents and correctly abstains", async () => {
    const dataset = JSON.parse(
      readFileSync("evals/retrieval.json", "utf8"),
    ) as EvaluationDataset;

    const env = { STEP_08_TEST_EMBEDDER: "1" };

    let answerableQuestions = 0;
    let foundInTopThree = 0;
    let correctAbstentions = 0;
    let abstentionQuestions = 0;

    for (const [tenantName, tenant] of Object.entries(dataset.tenants)) {
      const passages: Passage[] = tenant.documents.flatMap(
        (document: EvaluationDocument) =>
          splitIntoPassages(document.content).map((content) => ({
            documentId: document.documentId,
            content,
          })),
      );

      const passageEmbeddings = await embedTexts(
        passages.map((passage: Passage) => passage.content),
        env,
      );

      for (const question of tenant.questions) {
        const queryEmbedding = await embedText(question.query, env);

        const results: SearchResult[] = passages.map(
          (passage: Passage, index: number) => ({
            documentId: passage.documentId,
            similarity: queryEmbedding.reduce(
              (sum, value, i) =>
                sum + value * passageEmbeddings[index][i],
              0,
            ),
          }),
        ).sort(
          (a: SearchResult, b: SearchResult) =>
            b.similarity - a.similarity,
        );

        const bestSimilarity = results[0]?.similarity ?? 0;
        const topThree = results.slice(0, 3);

        if (question.expected === "abstain") {
          abstentionQuestions++;

          const shouldAbstain =
            bestSimilarity < CI_SIMILARITY_THRESHOLD;

          if (shouldAbstain) correctAbstentions++;

          expect(
            shouldAbstain,
            `${tenantName}/${question.id}: expected abstention, best similarity ${bestSimilarity.toFixed(4)}`,
          ).toBe(true);
        } else {
          answerableQuestions++;

          const expectedDocumentId = question.expected.documentId;

          const found = topThree.some(
            (result: SearchResult) =>
              result.documentId === expectedDocumentId,
          );

          if (found) foundInTopThree++;

          expect(
            bestSimilarity,
            `${tenantName}/${question.id}: answerable question fell below CI threshold`,
          ).toBeGreaterThanOrEqual(CI_SIMILARITY_THRESHOLD);

          expect(
            found,
            `${tenantName}/${question.id}: expected document missing from top three`,
          ).toBe(true);
        }
      }
    }

    console.log("Retrieval CI evaluation:", {
      threshold: CI_SIMILARITY_THRESHOLD,
      answerableQuestions,
      foundInTopThree,
      abstentionQuestions,
      correctAbstentions,
    });

    expect(foundInTopThree).toBe(answerableQuestions);
    expect(correctAbstentions).toBe(abstentionQuestions);
  });
});
