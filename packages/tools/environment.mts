import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
const server = new McpServer({ name: "workhub", version: "1.0.0" });
server.registerTool(
  "node_version",
  {
    description: "Report the Node.js version used by the local Runner.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => ({ content: [{ type: "text", text: process.version }] }),
);
await server.connect(new StdioServerTransport());
