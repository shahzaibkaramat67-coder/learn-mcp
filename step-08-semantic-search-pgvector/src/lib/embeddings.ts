
export const EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const EMBEDDING_DIMENSIONS = 1024;

export interface EmbeddingEnvironment {
  AI?: Ai;
  STEP_08_TEST_EMBEDDER?: string;
  POLICY_SIMILARITY_THRESHOLD?: string;
}

export type EmbeddingVector = number[];

/**
 * Produces deterministic vectors for tests and CI.
 * Similar texts with shared words and character patterns
 * receive overlapping vector features.
 */
function createTestEmbedding(input: string): EmbeddingVector {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);

  const normalized = input.toLowerCase().trim();
  const words = normalized.match(/[a-z0-9]+/g) ?? [];

  const features = [
    ...words,
    ...words.map((word) => `word:${word}`),
  ];

  for (const word of words) {
    if (word.length >= 3) {
      for (let i = 0; i <= word.length - 3; i++) {
        features.push(`tri:${word.slice(i, i + 3)}`);
      }
    }
  }

  for (const feature of features) {
    let hash = 2166136261;

    for (let i = 0; i < feature.length; i++) {
      hash ^= feature.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    const unsignedHash = hash >>> 0;
    const index = unsignedHash % EMBEDDING_DIMENSIONS;
    const sign = unsignedHash & 1 ? 1 : -1;

    vector[index] += sign;
  }

  const magnitude = Math.sqrt(
    vector.reduce((sum, value) => sum + value * value, 0),
  );

  if (magnitude > 0) {
    for (let i = 0; i < vector.length; i++) {
      vector[i] /= magnitude;
    }
  }

  return vector;
}

function validateEmbeddings(
  data: unknown,
  expectedCount: number,
): EmbeddingVector[] {
  if (!Array.isArray(data) || data.length !== expectedCount) {
    throw new Error(
      `Embedding model returned an unexpected number of vectors. Expected ${expectedCount}.`,
    );
  }

  return data.map((item, index) => {
    if (
      !Array.isArray(item) ||
      item.length !== EMBEDDING_DIMENSIONS ||
      !item.every(
        (value) => typeof value === "number" && Number.isFinite(value),
      )
    ) {
      throw new Error(
        `Invalid embedding at position ${index}. Expected exactly ${EMBEDDING_DIMENSIONS} finite numbers.`,
      );
    }

    return item as number[];
  });
}

/**
 * Embeds multiple texts using the same model for documents and queries.
 */
export async function embedTexts(
  texts: string[],
  env: EmbeddingEnvironment,
): Promise<EmbeddingVector[]> {
  if (texts.length === 0) {
    return [];
  }

  if (
    texts.some(
      (text) => typeof text !== "string" || text.trim().length === 0,
    )
  ) {
    throw new Error("Every text to embed must be a non-empty string.");
  }

  if (env.STEP_08_TEST_EMBEDDER === "1") {
    return texts.map(createTestEmbedding);
  }

  if (!env.AI) {
    throw new Error(
      "Workers AI binding is unavailable. Configure the AI binding or explicitly enable the test embedder.",
    );
  }

  const result = (await env.AI.run(EMBEDDING_MODEL, {
    text: texts,
  })) as { data?: unknown };

  return validateEmbeddings(result.data, texts.length);
}

/**
 * Convenience function for one query or passage.
 */
export async function embedText(
  text: string,
  env: EmbeddingEnvironment,
): Promise<EmbeddingVector> {
  const [embedding] = await embedTexts([text], env);
  return embedding;
}
