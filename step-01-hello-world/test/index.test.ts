
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exports } from "cloudflare:workers";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";

let client: Client;

beforeAll(async () => {
  client = new Client({
    name: "step-01-test-client",
    version: "1.0.0",
  });

  const transport = new StreamableHTTPClientTransport(
    new URL("http://localhost/mcp"),
    {
      fetch: (input, init) => {
        const request = new Request(input, init);
        request.headers.set("Host", "localhost");

        return exports.default.fetch(request);
      },
    },
  );

  await client.connect(transport);
});

afterAll(async () => {
  await client.close();
});

describe("Step 01 MCP Server", () => {
  it("should register both MCP tools", async () => {
    const { tools } = await client.listTools();

    const names = tools.map((tool) => tool.name);

    expect(names).toContain("greet");
    expect(names).toContain("get_time");
  });

  it("should greet a person by name", async () => {
    const result = await client.callTool({
      name: "greet",
      arguments: { name: "Shahzaib" },
    });

    expect(result.isError).not.toBe(true);
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: "Hello, Shahzaib! Welcome to the MCP server.",
    });
  });

  it("should return time in Asia/Karachi", async () => {
    const result = await client.callTool({
      name: "get_time",
      arguments: { timezone: "Asia/Karachi" },
    });

    expect(result.isError).not.toBe(true);

    const text = (result.content[0] as { text: string }).text;

    expect(text).toMatch(/GMT\+5|Pakistan Standard Time/);
  });

  it("should return UTC when timezone is omitted", async () => {
    const result = await client.callTool({
      name: "get_time",
      arguments: {},
    });

    expect(result.isError).not.toBe(true);

    const text = (result.content[0] as { text: string }).text;

    expect(text).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
  });

  it("should handle an invalid timezone", async () => {
    const result = await client.callTool({
      name: "get_time",
      arguments: { timezone: "Invalid/Timezone" },
    });

    expect(result.isError).toBe(true);
  });

  it("should handle 20 concurrent tool calls", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        client.callTool({
          name: "greet",
          arguments: { name: `User ${index + 1}` },
        }),
      ),
    );

    expect(results).toHaveLength(20);

    results.forEach((result, index) => {
      expect(result.isError).not.toBe(true);

      expect(result.content[0]).toMatchObject({
        type: "text",
        text: `Hello, User ${index + 1}! Welcome to the MCP server.`,
      });
    });
  });
});
