# Step 03 - Resources and Prompts

**Live MCP Server:**  
https://learn-mcp-step-03.shahzaibkaramat67.workers.dev/mcp

## Implementation

Implemented the three MCP primitives.

### 1. Tools - Model-controlled

- `list_notes`: Lists saved notes with optional tag filtering.
- `get_note`: Retrieves a note by ID.
- `create_note`: Creates and saves a note.
- `delete_note`: Deletes a note.

### 2. Resources - Application-controlled

- Implemented the dynamic resource URI template `note://{id}`.
- Resource listing returns saved notes.
- Resource reading retrieves an individual note's complete contents.
- Resource-list-changed notifications are sent after creating or deleting notes.

### 3. Prompts - User-controlled

- Implemented the `summarize_notes` prompt.
- Supports an optional `tag` argument.
- Instructs the model to list notes, read their resources, and summarize their contents without inventing information.

## Testing Results

### Automated Tests

- TypeScript typecheck: Passed.
- Vitest: 7 tests passed.
- Cloudflare Worker deployment: Successful.

### MCP Inspector

- Four tools discovered and tested.
- One prompt discovered and tested.
- Five resource URIs discovered during initial verification.
- One resource template discovered.
- `My First MCP Note` successfully read using its `note://` URI.
- `summarize_notes` tested without a tag.
- Resource list updated automatically after creating a note.
- Resource list updated automatically after deleting a note.

### ChatGPT Connector

The ChatGPT connector successfully executed all four tools:

- `list_notes`
- `get_note`
- `create_note`
- `delete_note`

The connector interface did not expose resource discovery, direct resource reading, or prompt discovery and execution.

`My First MCP Note` was retrieved through `get_note` rather than a direct `note://` resource. Resources and prompts were independently verified using MCP Inspector.

## Understanding the Three MCP Primitives

- **Tools:** The model chooses when to call a tool to perform an operation.
- **Resources:** The application or client chooses which resource to provide as context.
- **Prompts:** The user chooses a predefined prompt to guide the model.

## Reflections

1. **What is the difference between tools, resources, and prompts?**

   Tools let the model perform actions, resources provide information as context, and prompts provide reusable instructions selected by the user.

2. **Why are resources useful?**

   Resources allow clients to retrieve information when needed without requiring the model to perform an action through a tool.

3. **Why are prompts useful?**

   Prompts provide reusable instructions and workflows that users can select across compatible MCP clients.

## Evidence

Screenshots are stored in the `screenshots/` directory:

- `inspector-tools.jpg`
- `inspector-resources.jpg`
- `inspector-resource-read.jpg`
- `inspector-prompt.jpg`
- `inspector-notification-create.jpg`
- `inspector-notification-delete.jpg`
- `chatgpt-connector.jpg`