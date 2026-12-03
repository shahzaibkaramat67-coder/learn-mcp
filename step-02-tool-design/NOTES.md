# Step 02 – Tool Design

## MCP Server
- **Project:** Notes MCP Server
- **Platform:** Cloudflare Workers
- **Storage:** Cloudflare Workers KV
- **Transport:** Streamable HTTP
- **Live MCP URL:** https://learn-mcp-step-02.shahzaibkaramat67.workers.dev/mcp

## Implemented Tools
1. `create_note` – Create a note with a title, content, and tags.
2. `list_notes` – List notes, with optional tag filtering and limit.
3. `get_note` – Retrieve a note using its ID.
4. `delete_note` – Delete a note using its ID.

## Testing
- All 4 automated tests passed.
- TypeScript type checking passed.
- MCP Inspector testing completed successfully.
- ChatGPT integration testing completed successfully.
- Claude integration testing completed successfully.

## Tool Design Reflection

Good MCP tools should have clear names, specific input schemas, useful descriptions, structured outputs, and meaningful error handling.

The bad tool example `do_stuff` demonstrates why vague tool names and unclear input fields make tools difficult for AI assistants to understand and use.

During Claude testing, some responses displayed only short text summaries instead of all structured note fields. The underlying server responses were verified separately and contained the complete note data.

## Conclusion

Step 02 is implemented, tested, and deployed. The Notes MCP server successfully supports creating, listing, retrieving, and deleting notes using Cloudflare Workers KV.