
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// This factory creates a fresh MCP server for each request.
const handler = createMcpHandler(() => {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "1.0.0",
  });

  // Tool 1: Greet a person by name.
  server.registerTool(
    "greet",
    {
      title: "Greet",
      description: "Greet a person by their name.",
      inputSchema: z.object({
        name: z.string().min(1).describe("The name of the person to greet"),
      }),
    },
    async ({ name }) => ({
      content: [
        {
          type: "text",
          text: `Hello, ${name}! Welcome to the MCP server.`,
        },
      ],
    }),
  );

  // Tool 2: Get the current time, optionally in a specified timezone.
  server.registerTool(
    "get_time",
    {
      title: "Get Current Time",
      description: "Get the current date and time, optionally for an IANA timezone.",
      inputSchema: z.object({
        timezone: z
          .string()
          .optional()
          .describe("Optional IANA timezone, for example Asia/Karachi"),
      }),
    },
    async ({ timezone }) => {
      try {
        const now = new Date();

        const time = timezone
          ? new Intl.DateTimeFormat("en-US", {
              dateStyle: "full",
              timeStyle: "long",
              timeZone: timezone,
            }).format(now)
          : now.toISOString();

        return {
          content: [{ type: "text", text: time }],
        };
      } catch {
        return {
          content: [
            {
              type: "text",
              text: `Invalid IANA timezone: ${timezone}`,
            },
          ],
          isError: true,
        };
      }
    },
  );

  return server;
});

// Cloudflare Worker entry point.
export default {
  fetch: handler,
};
