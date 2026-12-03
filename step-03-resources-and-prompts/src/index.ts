
import { env } from "cloudflare:workers";
import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

// Cloudflare KV binding.
interface Env {
  NOTES: KVNamespace;
}

// Note data structure.
const NoteSchema = z.object({
  id: z.string(),
  title: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});

type Note = z.infer<typeof NoteSchema>;

// Structured output schemas.
const ListNotesOutputSchema = z.object({
  notes: z.array(NoteSchema),
  count: z.number(),
  hasMore: z.boolean(),
});

const GetNoteOutputSchema = z.object({
  found: z.boolean(),
  note: NoteSchema.nullable(),
});

const CreateNoteOutputSchema = z.object({
  created: z.boolean(),
  note: NoteSchema,
});

const DeleteNoteOutputSchema = z.object({
  deleted: z.boolean(),
  id: z.string(),
});

// Helper: read and validate a note from KV.
function parseNote(value: string | null): Note | null {
  if (!value) return null;

  try {
    const parsed: unknown = JSON.parse(value);
    const result = NoteSchema.safeParse(parsed);

    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

// Helper: return a recoverable tool error.
function toolError(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

// Helper: read all saved notes.
async function readAllNotes(workerEnv: Env): Promise<Note[]> {
  const result = await workerEnv.NOTES.list({
    prefix: "note:",
    limit: 1000,
  });

  const storedNotes = await Promise.all(
    result.keys.map(async (key) => {
      const value = await workerEnv.NOTES.get(key.name);
      return parseNote(value);
    }),
  );

  return storedNotes
    .filter((note): note is Note => note !== null)
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() -
        new Date(a.createdAt).getTime(),
    );
}

// Create the MCP server.
function createServer() {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "1.0.0",
  });

  // RESOURCE: Read an individual note using note://{id}.
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const notes = await readAllNotes(env as Env);

        return {
          resources: notes.map((note) => ({
            uri: `note://${note.id}`,
            name: note.title,
            title: note.title,
            description: `Saved note. Tags: ${
              note.tags.join(", ") || "none"
            }`,
            mimeType: "text/plain",
          })),
        };
      },
    }),
    {
      title: "Saved Notes",
      description:
        "Read an individual saved note using its note:// URI.",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const id = String(variables.id);
      const value = await env.NOTES.get(`note:${id}`);
      const note = parseNote(value);

      if (!note) {
        throw new Error(`No note found with ID: ${id}`);
      }

      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: [
              `Title: ${note.title}`,
              `ID: ${note.id}`,
              `Tags: ${note.tags.join(", ") || "none"}`,
              `Created: ${note.createdAt}`,
              `Updated: ${note.updatedAt}`,
              "",
              note.content,
            ].join("\n"),
          },
        ],
      };
    },
  );

  // PROMPT: Summarize saved notes, optionally filtered by tag.
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Notes",
      description:
        "Prepare a useful summary of saved notes. Optionally filter by tag.",
      argsSchema: z.object({
        tag: z.string().trim().min(1).max(30).optional()
          .describe("Optional tag to filter the saved notes."),
      }),
    },
    ({ tag }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "Summarize the saved notes for me.",
              tag
                ? `Only include notes tagged "${tag}".`
                : "Include all saved notes.",
              "First use the list_notes tool to find the relevant notes.",
              "Then read the corresponding note:// resources to get their full contents.",
              "Provide a concise summary of the important information.",
              "Organize related ideas together.",
              "Do not invent information that is not present in the notes.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  // TOOL 1: List notes.
  server.registerTool(
    "list_notes",
    {
      title: "List Notes",
      description:
        "List saved notes. Optionally filter by tag and control the maximum number of results.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(100).default(20)
          .describe("Maximum number of notes to return, from 1 to 100."),
        tag: z.string().trim().min(1).max(30).optional()
          .describe("Optional tag used to filter notes."),
      }),
      outputSchema: ListNotesOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ limit, tag }) => {
      try {
        const result = await env.NOTES.list({
          prefix: "note:",
          limit: 1000,
        });

        const storedNotes = await Promise.all(
          result.keys.map(async (key) => {
            const value = await env.NOTES.get(key.name);
            return parseNote(value);
          }),
        );

        let notes = storedNotes.filter(
          (note): note is Note => note !== null,
        );

        if (tag) {
          notes = notes.filter((note) =>
            note.tags.some(
              (item) => item.toLowerCase() === tag.toLowerCase(),
            ),
          );
        }

        notes.sort(
          (a, b) =>
            new Date(b.createdAt).getTime() -
            new Date(a.createdAt).getTime(),
        );

        const selectedNotes = notes.slice(0, limit);

        const output = {
          notes: selectedNotes,
          count: selectedNotes.length,
          hasMore: notes.length > limit || !result.list_complete,
        };

        return {
          content: [
            {
              type: "text" as const,
              text: `Found ${output.count} note(s).`,
            },
          ],
          structuredContent: output,
        };
      } catch {
        return toolError(
          "Unable to list notes. Please try again later.",
        );
      }
    },
  );

  // TOOL 2: Get one note by ID.
  server.registerTool(
    "get_note",
    {
      title: "Get Note",
      description:
        "Retrieve the complete contents of a saved note using its exact ID.",
      inputSchema: z.object({
        id: z.string().trim().min(1).max(100)
          .describe("The unique ID of the note."),
      }),
      outputSchema: GetNoteOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const value = await env.NOTES.get(`note:${id}`);
        const note = parseNote(value);

        const output = {
          found: note !== null,
          note,
        };

        return {
          content: [
            {
              type: "text" as const,
              text: note
                ? `Retrieved note: ${note.title}`
                : `No note found with ID: ${id}`,
            },
          ],
          structuredContent: output,
        };
      } catch {
        return toolError(
          "Unable to retrieve this note. Please try again later.",
        );
      }
    },
  );

  // TOOL 3: Create a note.
  server.registerTool(
    "create_note",
    {
      title: "Create Note",
      description:
        "Create and permanently save a note with a title, content, and optional tags.",
      inputSchema: z.object({
        title: z.string().trim().min(1).max(100)
          .describe("Note title, maximum 100 characters."),
        content: z.string().trim().min(1).max(5000)
          .describe("Note content, maximum 5000 characters."),
        tags: z.array(
          z.string().trim().min(1).max(30),
        ).max(5).default([])
          .describe("Optional list of up to five tags."),
      }),
      outputSchema: CreateNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ title, content, tags }) => {
      try {
        const now = new Date().toISOString();

        const note: Note = {
          id: crypto.randomUUID(),
          title,
          content,
          tags,
          createdAt: now,
          updatedAt: now,
        };

        await env.NOTES.put(
          `note:${note.id}`,
          JSON.stringify(note),
        );

        // Notify clients that the resource list has changed.
        handler.notify.resourcesChanged();

        return {
          content: [
            {
              type: "text" as const,
              text: `Note "${note.title}" created successfully. ID: ${note.id}`,
            },
          ],
          structuredContent: {
            created: true,
            note,
          },
        };
      } catch {
        return toolError(
          "Unable to create the note. Please try again later.",
        );
      }
    },
  );

  // TOOL 4: Delete a note.
  server.registerTool(
    "delete_note",
    {
      title: "Delete Note",
      description:
        "Permanently delete a saved note using its exact ID. This action cannot be undone.",
      inputSchema: z.object({
        id: z.string().trim().min(1).max(100)
          .describe("The unique ID of the note to delete."),
      }),
      outputSchema: DeleteNoteOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const key = `note:${id}`;
        const existing = await env.NOTES.get(key);

        if (!existing) {
          return {
            content: [
              {
                type: "text" as const,
                text: `No note found with ID: ${id}`,
              },
            ],
            structuredContent: {
              deleted: false,
              id,
            },
          };
        }

        await env.NOTES.delete(key);

        // Notify clients that the resource list has changed.
        handler.notify.resourcesChanged();

        return {
          content: [
            {
              type: "text" as const,
              text: `Note ${id} deleted successfully.`,
            },
          ],
          structuredContent: {
            deleted: true,
            id,
          },
        };
      } catch {
        return toolError(
          "Unable to delete the note. Please try again later.",
        );
      }
    },
  );

  return server;
}

// Create one handler so notification routing is shared.
const handler = createMcpHandler(createServer);

// Cloudflare Worker entry point.
export default {
  fetch(request: Request, workerEnv: Env, ctx: ExecutionContext) {
    return handler(request, workerEnv, ctx);
  },
} satisfies ExportedHandler<Env>;
