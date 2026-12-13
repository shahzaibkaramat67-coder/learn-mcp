import { defineConfig } from "vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@better-auth/sso": fileURLToPath(
        new URL("./test/mocks/sso.ts", import.meta.url),
      ),
    },
  },
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./wrangler.test.jsonc",
      },
      miniflare: {
        bindings: {
          AUTH_MIGRATION_EXECUTION_SECRET: "local-test-execution-secret",
          TENANT_RECONCILIATION_SECRET: "local-test-reconciliation-secret",
          BETTER_AUTH_URL: "http://127.0.0.1:8787",
          MCP_RESOURCE_URL: "http://127.0.0.1:8787/mcp",
        },
      },
    }),
  ],
  test: {
    include: ["test/index.test.ts"],
    testTimeout: 15000,
  },
});
