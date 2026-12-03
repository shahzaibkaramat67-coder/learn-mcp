https://learn-mcp-step-01.shahzaibkaramat67.workers.dev/mcp

# Step 01 — Hello World: Remote MCP Server

## Overview

This project implements a minimal remote Model Context Protocol (MCP) server using TypeScript and Cloudflare Workers.

The server uses Streamable HTTP transport and exposes two tools: `greet` and `get_time`.

A fresh `McpServer` instance is created for each request through a server factory. This supports stateless request handling.

## Server Information

- **Server name:** `learn-mcp-step-01`
- **Version:** `1.0.0`
- **Platform:** Cloudflare Workers
- **Language:** TypeScript
- **Transport:** Streamable HTTP
- **Endpoint:** `https://learn-mcp-step-01.shahzaibkaramat67.workers.dev/mcp`
- **Entry point:** `src/index.ts`

## Available MCP Tools

### 1. greet

Greets a person using their name.

**Input:**
- `name` — Required string containing the person's name.

**Example input:**

```json
{
  "name": "Shahzaib"
}
```

**Example output:**

```text
Hello, Shahzaib! Welcome to the MCP server.
```

### 2. get_time

Returns the current date and time. It accepts an optional IANA timezone.

**Input:**
- `timezone` — Optional string, such as `Asia/Karachi`.

**Example input:**

```json
{
  "timezone": "Asia/Karachi"
}
```

When a timezone is provided, the server formats the date and time for that timezone. If no timezone is provided, it returns the current time in ISO 8601 UTC format.

Invalid timezone values are handled with an MCP tool error response.

## Technologies and Packages

- TypeScript
- Cloudflare Workers
- Wrangler
- `@modelcontextprotocol/server`
- `agents/mcp/server`
- Zod
- Vitest
- Cloudflare Vitest Plugin
- MCP Inspector

## Run the Server Locally

Open a terminal in the project directory:

```powershell
cd "D:\Panaversity project\inventory-stock-checker\learn-mcp\step-01-hello-world"
```

Install dependencies:

```powershell
npm install
```

Start the local Cloudflare Worker:

```powershell
npx wrangler dev
```

The local server runs at:

```text
http://127.0.0.1:8787
```

The MCP endpoint is:

```text
http://127.0.0.1:8787/mcp
```

## Test with MCP Inspector

Start MCP Inspector:

```powershell
npx @modelcontextprotocol/inspector
```

Open the Inspector:

```text
http://127.0.0.1:6274
```

Connect using Streamable HTTP and the deployed MCP endpoint:

```text
https://learn-mcp-step-01.shahzaibkaramat67.workers.dev/mcp
```

The Inspector successfully connected to the server and listed both tools:

- `greet`
- `get_time`

Both tools were tested successfully.

## Automated Tests

Run the test suite:

```powershell
npm test
```

The test suite contains six successful tests:

1. Verifies that both MCP tools are registered.
2. Tests the `greet` tool.
3. Tests `get_time` using the `Asia/Karachi` timezone.
4. Tests UTC output when the timezone is omitted.
5. Tests invalid timezone handling.
6. Tests 20 concurrent tool calls.

**Test result: 6 tests passed.**

The concurrent test verifies that multiple tool calls can be handled independently.

## Type Checking

Run TypeScript type checking:

```powershell
npm run typecheck
```

This command refreshes Cloudflare Worker types and runs the TypeScript compiler.

## Deploy to Cloudflare Workers

Deploy the Worker:

```powershell
npx wrangler deploy
```

The deployed MCP server is available at:

```text
https://learn-mcp-step-01.shahzaibkaramat67.workers.dev/mcp
```

## ChatGPT Integration

The deployed MCP server was connected to ChatGPT.

The `greet` tool was successfully called with the name `Shahzaib`, and the server returned:

```text
Hello, Shahzaib! Welcome to the MCP server.
```

The `get_time` tool was also called successfully.

## Project Configuration

The Cloudflare Worker configuration is stored in `wrangler.jsonc`.

Important settings:

- Worker name: `learn-mcp-step-01`
- Entry point: `src/index.ts`
- Compatibility date: `2026-12-02`

The original bootcamp `README.md` has been kept unchanged.

## Reflections

### 1. What I learned

I learned how to build a remote MCP server using TypeScript and Cloudflare Workers. I understood how MCP tools work, how to define their input schemas using Zod, and how applications such as ChatGPT can connect to an MCP server and call its tools. I also learned how to test the server using MCP Inspector and automated tests.

### 2. What was the hardest part, and how did I overcome it?

The most challenging part was understanding how to connect the remote MCP server and verify that its tools were working correctly. I overcame this by following the implementation step by step, testing the server locally, using MCP Inspector to check the connection and tools, and then deploying it to Cloudflare Workers. Running the automated tests also helped me confirm that both tools worked correctly, including 20 concurrent tool calls.

### 3. What I will learn next on my own

Next, I want to learn more about MCP architecture, tool design, resources, prompts, and how MCP servers communicate with AI applications. I also want to practise building more useful MCP tools and connecting them with AI agents to create practical applications.