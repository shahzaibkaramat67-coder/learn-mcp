
import { describe, expect, it, vi } from "vitest";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  embedText,
  embedTexts,
} from "../src/lib/embeddings";

describe("embedding service", () => {
  const testEnvironment = {
    STEP_08_TEST_EMBEDDER: "1",
  };

  it("creates a vector with exactly 1024 dimensions", async () => {
    const result = await embedText(
      "Company returns policy",
      testEnvironment,
    );

    expect(result).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(result.every(Number.isFinite)).toBe(true);
  });

  it("produces deterministic vectors for identical text", async () => {
    const first = await embedText("Cold storage products", testEnvironment);
    const second = await embedText("Cold storage products", testEnvironment);

    expect(first).toEqual(second);
  });

  it("produces different vectors for different text", async () => {
    const first = await embedText("Cold storage products", testEnvironment);
    const second = await embedText("Customer payment terms", testEnvironment);

    expect(first).not.toEqual(second);
  });

  it("supports embedding multiple texts", async () => {
    const results = await embedTexts(
      ["Discount rules", "Returns rules"],
      testEnvironment,
    );

    expect(results).toHaveLength(2);
    expect(results[0]).toHaveLength(1024);
    expect(results[1]).toHaveLength(1024);
  });

  it("returns an empty array for an empty batch", async () => {
    await expect(embedTexts([], testEnvironment)).resolves.toEqual([]);
  });

  it("rejects empty text", async () => {
    await expect(embedText("   ", testEnvironment)).rejects.toThrow(
      "Every text to embed must be a non-empty string.",
    );
  });

  it("requires the AI binding outside test mode", async () => {
    await expect(
      embedText("Discount rules", {}),
    ).rejects.toThrow("Workers AI binding is unavailable");
  });

  it("calls the BGE-M3 model in production mode", async () => {
    const run = vi.fn(async () => ({
      data: [new Array(1024).fill(0.25)],
    }));

    const environment = {
      AI: { run } as unknown as Ai,
    };

    const result = await embedText("Discount rules", environment);

    expect(run).toHaveBeenCalledWith(EMBEDDING_MODEL, {
      text: ["Discount rules"],
    });
    expect(result).toHaveLength(1024);
  });

  it("rejects vectors with the wrong dimensions", async () => {
    const environment = {
      AI: {
        run: vi.fn(async () => ({
          data: [[0.1, 0.2, 0.3]],
        })),
      } as unknown as Ai,
    };

    await expect(
      embedText("Discount rules", environment),
    ).rejects.toThrow("Expected exactly 1024 finite numbers");
  });

  it("rejects non-finite vector values", async () => {
    const invalidVector = new Array(1024).fill(0.1);
    invalidVector[10] = Number.NaN;

    const environment = {
      AI: {
        run: vi.fn(async () => ({
          data: [invalidVector],
        })),
      } as unknown as Ai,
    };

    await expect(
      embedText("Discount rules", environment),
    ).rejects.toThrow("finite numbers");
  });

  it("rejects an unexpected number of returned vectors", async () => {
    const environment = {
      AI: {
        run: vi.fn(async () => ({
          data: [],
        })),
      } as unknown as Ai,
    };

    await expect(
      embedText("Discount rules", environment),
    ).rejects.toThrow("unexpected number of vectors");
  });
});
