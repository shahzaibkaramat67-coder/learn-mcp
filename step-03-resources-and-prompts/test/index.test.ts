
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exports } from "cloudflare:workers";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";

let client: Client;

beforeAll(async () => {
  client = new Client({
    name: "step-03-test-client",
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

describe("Step 03 Notes MCP Server", () => {
  it("should register all four Notes tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name);

    expect(names).toContain("list_notes");
    expect(names).toContain("get_note");
    expect(names).toContain("create_note");
    expect(names).toContain("delete_note");
    expect(names).toHaveLength(4);
  });

  it("should register the note resource template", async () => {
    const { resourceTemplates } = await client.listResourceTemplates();

    const noteTemplate = resourceTemplates.find(
      (template) => template.name === "note",
    );

    expect(noteTemplate).toBeDefined();
    expect(noteTemplate?.uriTemplate).toBe("note://{id}");
  });

  it("should create and read a note as a resource", async () => {
    const createResult = await client.callTool({
      name: "create_note",
      arguments: {
        title: "Resource Test Note",
        content: "Testing the Step 03 note resource.",
        tags: ["step03-test"],
      },
    });

    expect(createResult.isError).not.toBe(true);

    const created = createResult.structuredContent as {
      created: boolean;
      note: { id: string };
    };

    expect(created.created).toBe(true);

    const noteId = created.note.id;
    expect(noteId).toBeTruthy();

    // Confirm the note appears in the resource listing.
    const { resources } = await client.listResources();

    expect(
      resources.some((resource) => resource.uri === `note://${noteId}`),
    ).toBe(true);

    // Read the note through its resource URI.
    const readResult = await client.readResource({
      uri: `note://${noteId}`,
    });

    expect(readResult.contents.length).toBeGreaterThan(0);

    const resourceContent = readResult.contents[0];

    expect("text" in resourceContent).toBe(true);

    if (!("text" in resourceContent)) {
      throw new Error("Expected a text resource.");
    }

    expect(resourceContent.text).toContain("Resource Test Note");
    expect(resourceContent.text).toContain(
      "Testing the Step 03 note resource.",
    );

    // Clean up the test note.
    const deleteResult = await client.callTool({
      name: "delete_note",
      arguments: { id: noteId },
    });

    expect(deleteResult.isError).not.toBe(true);

    const deleted = deleteResult.structuredContent as {
      deleted: boolean;
    };

    expect(deleted.deleted).toBe(true);
  }, 30000);

  it("should register and run the summarize_notes prompt", async () => {
    const { prompts } = await client.listPrompts();

    expect(
      prompts.some((prompt) => prompt.name === "summarize_notes"),
    ).toBe(true);

    const result = await client.getPrompt({
      name: "summarize_notes",
      arguments: {
        tag: "bootcamp",
      },
    });

    expect(result.messages.length).toBeGreaterThan(0);

    const promptText = result.messages
      .map((message) =>
        message.content.type === "text" ? message.content.text : "",
      )
      .join("\n");

    expect(promptText).toContain('tagged "bootcamp"');
    expect(promptText).toContain("list_notes");
    expect(promptText).toContain("note://");
  });

 
it("should create, retrieve, list, and delete a note", async () => {
  // 1. Create a note.
  const createResult = await client.callTool({
    name: "create_note",
    arguments: {
      title: "Automated Test Note",
      content: "Testing the Step 03 Notes MCP server.",
      tags: ["step03-test", "MCP"],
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
    "Testing the Step 03 Notes MCP server.",
  );
  expect(created.note.tags).toContain("step03-test");

  const createdNoteId = created.note.id;
  expect(createdNoteId).toBeTruthy();

  // 2. Retrieve the created note directly by ID.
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

  // 3. Test the notes listing response.
  // KV listing is eventually consistent, so do not assume
  // a newly created note appears immediately in the index.
  const listResult = await client.callTool({
    name: "list_notes",
    arguments: {
      limit: 20,
      tag: "step03-test",
    },
  });

  expect(listResult.isError).not.toBe(true);

  const listed = listResult.structuredContent as {
    notes: Array<{
      id: string;
      title: string;
      tags: string[];
    }>;
    count: number;
    hasMore: boolean;
  };

  expect(Array.isArray(listed.notes)).toBe(true);
  expect(typeof listed.count).toBe("number");
  expect(typeof listed.hasMore).toBe("boolean");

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
}, 30000);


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
