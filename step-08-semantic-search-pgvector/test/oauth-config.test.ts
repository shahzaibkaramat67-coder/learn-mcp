import { describe, expect, it } from "vitest";
import {
  getMcpResource,
  getOAuthIssuer,
  getOAuthJwksUrl,
} from "../src/lib/auth";

describe("Step 08 OAuth configuration", () => {
  it("uses the production Step 08 application as its issuer", () => {
    expect(
      getOAuthIssuer({
        BETTER_AUTH_URL:
          "https://learn-mcp-step-08.shahzaibkaramat67.workers.dev",
      }),
    ).toBe(
      "https://learn-mcp-step-08.shahzaibkaramat67.workers.dev/api/auth",
    );
  });

  it("uses the Step 08 JWKS endpoint", () => {
    expect(
      getOAuthJwksUrl({
        BETTER_AUTH_URL:
          "https://learn-mcp-step-08.shahzaibkaramat67.workers.dev",
      }),
    ).toBe(
      "https://learn-mcp-step-08.shahzaibkaramat67.workers.dev/api/auth/jwks",
    );
  });

  it("uses the explicit production MCP resource", () => {
    expect(
      getMcpResource({
        STEP_08_AUTH_DB: {} as D1Database,
        BETTER_AUTH_SECRET: "test-only",
        BETTER_AUTH_URL:
          "https://learn-mcp-step-08.shahzaibkaramat67.workers.dev",
        APPLICATION_URL:
          "https://learn-mcp-step-08.shahzaibkaramat67.workers.dev",
        MCP_RESOURCE_URL:
          "https://learn-mcp-step-08.shahzaibkaramat67.workers.dev/mcp",
      }),
    ).toBe(
      "https://learn-mcp-step-08.shahzaibkaramat67.workers.dev/mcp",
    );
  });

  it("uses the loopback MCP resource for local development", () => {
    expect(
      getMcpResource({
        STEP_08_AUTH_DB: {} as D1Database,
        BETTER_AUTH_SECRET: "test-only",
        BETTER_AUTH_URL: "http://127.0.0.1:8787",
        APPLICATION_URL: "http://127.0.0.1:8787",
        MCP_RESOURCE_URL: "http://127.0.0.1:8787/mcp",
      }),
    ).toBe("http://127.0.0.1:8787/mcp");
  });
});
