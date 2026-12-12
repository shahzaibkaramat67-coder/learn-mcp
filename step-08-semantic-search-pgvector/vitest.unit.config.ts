import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "test/tenant-context.test.ts",
      "test/tenant-router.test.ts",
      "test/tenant-provisioning.test.ts",
      "test/member-removal.test.ts",
      "test/member-migration.test.ts",
      "test/sales-provisioning.test.ts",
      "test/d1-independence.test.ts",
      "test/tenant-database.test.ts",
      "test/tenant-database-router.test.ts",
      "test/company-tools.test.ts",
      "test/embeddings.test.ts",
      "test/retrieval-evaluation.test.ts",
      "test/product-tools.test.ts",
      "test/policy-tools.test.ts",
    ],
    testTimeout: 5000,
  },
});
