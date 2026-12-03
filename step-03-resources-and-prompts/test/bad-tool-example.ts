import { McpServer } from "@modelcontextprotocol/server";
import {z} from "zod"
const server = new McpServer({
  name: "bad-example",
  version: "1.0.0",
});

server.registerTool(
  "do_stuff",
  {
    inputSchema: {
      x: z.string(),
      y: z.string(),
    },
  },
  async ({ x, y }) => {
    return {
      content: [
        {
          type: "text",
          text: `Result: ${x} ${y}`,
        },
      ],
    };
  },
);