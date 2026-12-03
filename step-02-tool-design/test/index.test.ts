
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exports } from "cloudflare:workers";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";

let client: Client;
let createdNoteId = "";

beforeAll(async () => {
  client = new Client({
    name: "step-02-test-client",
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

describe("Step 02 Notes MCP Server", () => {
  it("should register all four Notes tools", async () => {
    const { tools } = await client.listTools();

    const names = tools.map((tool) => tool.name);

    expect(names).toContain("list_notes");
    expect(names).toContain("get_note");
    expect(names).toContain("create_note");
    expect(names).toContain("delete_note");

    expect(names).toHaveLength(4);
  });

  it("should create, retrieve, list, and delete a note", async () => {
    // 1. Create a note.
    const createResult = await client.callTool({
      name: "create_note",
      arguments: {
        title: "Automated Test Note",
        content: "Testing the Step 02 Notes MCP server.",
        tags: ["step02-test", "MCP"],
      },
    });

    expect(createResult.isError).not.toBe(true);

    const created = createResult.structuredContent as {
      created: boolean;
      note: {
        id: string;
        title: string;
        content: string;
        tags: string[];
      };
    };

    expect(created.created).toBe(true);
    expect(created.note.title).toBe("Automated Test Note");
    expect(created.note.content).toBe(
      "Testing the Step 02 Notes MCP server.",
    );

    expect(created.note.tags).toContain("step02-test");

    createdNoteId = created.note.id;

    expect(createdNoteId).toBeTruthy();

    // 2. Retrieve the created note.
    const getResult = await client.callTool({
      name: "get_note",
      arguments: { id: createdNoteId },
    });

    expect(getResult.isError).not.toBe(true);

    const retrieved = getResult.structuredContent as {
      found: boolean;
      note: {
        id: string;
        title: string;
      } | null;
    };

    expect(retrieved.found).toBe(true);
    expect(retrieved.note?.id).toBe(createdNoteId);
    expect(retrieved.note?.title).toBe("Automated Test Note");

    // 3. List notes using the test tag.
    const listResult = await client.callTool({
      name: "list_notes",
      arguments: {
        limit: 20,
        tag: "step02-test",
      },
    });

    expect(listResult.isError).not.toBe(true);

    const listed = listResult.structuredContent as {
      notes: Array<{ id: string }>;
      count: number;
      hasMore: boolean;
    };

    expect(listed.count).toBeGreaterThanOrEqual(1);

    expect(
      listed.notes.some((note) => note.id === createdNoteId),
    ).toBe(true);

    // 4. Delete the created note.
    const deleteResult = await client.callTool({
      name: "delete_note",
      arguments: { id: createdNoteId },
    });

    expect(deleteResult.isError).not.toBe(true);

    const deleted = deleteResult.structuredContent as {
      deleted: boolean;
      id: string;
    };

    expect(deleted.deleted).toBe(true);
    expect(deleted.id).toBe(createdNoteId);

    // 5. Confirm the note no longer exists.
    const verifyResult = await client.callTool({
      name: "get_note",
      arguments: { id: createdNoteId },
    });

    const verified = verifyResult.structuredContent as {
      found: boolean;
      note: null;
    };

    expect(verified.found).toBe(false);
    expect(verified.note).toBeNull();
  }, 20000);

  it("should handle a missing note gracefully", async () => {
    const result = await client.callTool({
      name: "get_note",
      arguments: {
        id: "non-existent-note-for-testing",
      },
    });

    expect(result.isError).not.toBe(true);

    const output = result.structuredContent as {
      found: boolean;
      note: null;
    };

    expect(output.found).toBe(false);
    expect(output.note).toBeNull();
  });

  it("should handle deletion of a missing note", async () => {
    const result = await client.callTool({
      name: "delete_note",
      arguments: {
        id: "non-existent-note-for-testing",
      },
    });

    expect(result.isError).not.toBe(true);

    const output = result.structuredContent as {
      deleted: boolean;
      id: string;
    };

    expect(output.deleted).toBe(false);
  });
});
