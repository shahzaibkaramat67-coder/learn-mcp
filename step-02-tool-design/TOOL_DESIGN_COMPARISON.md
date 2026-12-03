
# MCP Tool Design: Good vs Bad

## Good Tool Design

The Notes MCP server provides four clearly named tools:

- `create_note`: Creates a note with a title, content, and tags.
- `get_note`: Retrieves a note using its ID.
- `list_notes`: Lists notes with optional filtering.
- `delete_note`: Deletes a note using its ID.

Good design characteristics:

- Clear and descriptive tool names.
- Specific input schemas with validation.
- Descriptions explain what each tool does.
- Structured output makes results predictable.
- Read-only and destructive annotations communicate tool behavior.
- Errors are handled with useful messages.

## Bad Tool Design

The separate `bad-tool-example.ts` demonstrates a poorly designed tool named `do_stuff`.

Problems:

- The name does not explain the tool's purpose.
- Input fields `x` and `y` are vague.
- No meaningful descriptions explain the inputs.
- The output does not communicate a clear purpose.
- An AI assistant may struggle to decide when to use this tool.

## Comparison

| Feature | Good Design | Bad Design |
|---|---|---|
| Tool name | Descriptive | Vague |
| Input fields | Meaningful | Unclear |
| Validation | Specific | Weak |
| Description | Clear | Missing |
| Output | Structured | Generic |
| AI tool selection | Easier | Harder |

## Reflection

MCP tool design is important because AI assistants use tool names, descriptions, and input schemas to understand which tool to call and how to use it. Clear naming, validation, descriptions, structured outputs, and useful errors make tools more reliable and easier for AI assistants to use.
