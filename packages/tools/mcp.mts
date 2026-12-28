import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { type McpDef, McpServer } from "@workhub/contracts/contracts.mts";
export class McpConnections {
  private clients = new Map<string, Client>();
  private pending = new Map<string, Promise<Client>>();
  private cwd: string;
  constructor(cwd: string) {
    this.cwd = cwd;
  }
  async connect(input: McpDef) {
    const spec = McpServer.parse(input);
    if (
      spec.executableDigest &&
      (!spec.command ||
        createHash("sha256")
          .update(readFileSync(spec.command))
          .digest("hex") !== spec.executableDigest)
    )
      throw Error("MCP executable changed");
    if (!spec.enabled) throw Error("MCP server is disabled");
    if (
      spec.transport !== "stdio" &&
      spec.envNames.length &&
      !process.env[spec.envNames[0]]
    )
      throw Error(
        "Missing MCP credential environment variable: " + spec.envNames[0],
      );
    const key = JSON.stringify(spec);
    if (this.clients.has(key)) return this.clients.get(key)!;
    if (this.pending.has(key)) return this.pending.get(key)!;
    const promise = (async () => {
      const client = new Client(
        { name: "flowtory", version: "0.2.0" },
        { capabilities: {} },
      );
      const env = Object.fromEntries(
        ["PATH", "HOME", "USER", "TMPDIR", "LANG", ...spec.envNames]
          .filter((k) => process.env[k] !== undefined)
          .map((k) => [k, process.env[k]!]),
      );
      const transport =
        spec.transport === "stdio"
          ? new StdioClientTransport({
              command: spec.command!,
              args: spec.args,
              cwd: spec.cwd || this.cwd,
              env,
              stderr: "pipe",
            })
          : new StreamableHTTPClientTransport(new URL(spec.url!), {
              requestInit: spec.envNames.length
                ? {
                    headers: {
                      Authorization:
                        "Bearer " + (process.env[spec.envNames[0]] || ""),
                    },
                  }
                : undefined,
            });
      if (transport instanceof StdioClientTransport)
        transport.stderr?.on("data", () => {});
      try {
        await client.connect(transport, { timeout: 15000 });
        this.clients.set(key, client);
        return client;
      } catch (e) {
        await client.close().catch(() => {});
        throw Error("MCP connection failed: " + (e as Error).message);
      } finally {
        this.pending.delete(key);
      }
    })();
    this.pending.set(key, promise);
    return promise;
  }
  async tools(spec: McpDef) {
    const client = await this.connect(spec);
    const tools = [];
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined, {
        timeout: 15000,
      });
      tools.push(...page.tools);
      cursor = page.nextCursor;
      if (cursor && cursors.has(cursor))
        throw Error("MCP tool pagination repeated a cursor");
      if (cursor) cursors.add(cursor);
      if (tools.length > 10000 || cursors.size > 100)
        throw Error("MCP tool catalog exceeds limit");
    } while (cursor);
    if (new Set(tools.map((tool) => tool.name)).size !== tools.length)
      throw Error("MCP tool catalog contains duplicate names");
    return tools;
  }
  async call(
    spec: McpDef,
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ) {
    const client = await this.connect(spec);
    const result = await client.callTool(
      { name: tool, arguments: args },
      undefined,
      {
        signal,
        timeout: 120000,
      },
    );
    if (result.isError)
      throw Error(
        "MCP tool returned an error: " +
          JSON.stringify(result.content).slice(0, 1000),
      );
    return result;
  }
  async close() {
    await Promise.allSettled(this.pending.values());
    await Promise.allSettled([...this.clients.values()].map((c) => c.close()));
    this.clients.clear();
  }
}
