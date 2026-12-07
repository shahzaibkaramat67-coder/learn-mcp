
import { describe, expect, it } from "vitest";
import { SELF } from "cloudflare:test";

async function sendRequest(
  path: string,
  method = "GET",
  headers?: HeadersInit,
): Promise<Response> {
  return SELF.fetch(`http://localhost${path}`, {
    method,
    headers,
  });
}

describe("Step 04 Authorization", () => {
  it("should reject unauthenticated MCP requests", async () => {
    const response = await sendRequest("/mcp", "POST", {
      "Content-Type": "application/json",
    });

    expect(response.status).toBe(401);
  });

  it("should reject unauthenticated GET requests to the MCP endpoint", async () => {
    const response = await sendRequest("/mcp", "GET");

    expect(response.status).toBe(401);
  });

  it("should reject unauthorized database migrations", async () => {
    const response = await sendRequest("/_internal/migrate", "POST");

    expect(response.status).toBe(401);
  });

  it("should reject GET requests to the migration endpoint", async () => {
    const response = await sendRequest("/_internal/migrate", "GET");

    expect(response.status).toBe(405);
  });

  it("should return 404 for unknown routes", async () => {
    const response = await sendRequest("/unknown-route");

    expect(response.status).toBe(404);
  });

  it("should expose OAuth authorization server metadata", async () => {
    const response = await sendRequest(
      "/api/auth/.well-known/oauth-authorization-server",
    );

    expect(response.status).toBe(200);

    const metadata = (await response.json()) as {
      authorization_endpoint?: string;
      token_endpoint?: string;
    };

    expect(metadata.authorization_endpoint).toBeDefined();
    expect(metadata.token_endpoint).toBeDefined();
  });

  it("should expose protected resource metadata", async () => {
    const response = await sendRequest(
      "/.well-known/oauth-protected-resource",
    );

    expect(response.status).toBe(200);

    const metadata = (await response.json()) as {
      authorization_servers?: string[];
    };

    expect(metadata.authorization_servers).toBeDefined();
    expect(metadata.authorization_servers?.length).toBeGreaterThan(0);
  });
});
