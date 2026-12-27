import { createHash } from "node:crypto";
// A per-attempt MCP capability gateway. CLI agents receive only this server.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { McpDef } from "@workhub/contracts/contracts.mts";
import { McpConnections } from "./mcp.mts";
import { ProcessManager } from "./process.mts";

interface Config {
  enabledTools?: string[];
  root: string;
  write: boolean;
  commands: string[][];
  mcpServers: McpDef[];
  bindings: { serverId: string; tools: string[] }[];
  trace: string;
  artifactRoot?: string;
  artifacts?: { id: string; relativePath: string; digest: string }[];
}
const config = JSON.parse(readFileSync(process.argv[2], "utf8")) as Config;
const root = realpathSync(config.root),
  mcp = new McpConnections(root),
  processes = new ProcessManager(),
  server = new McpServer({ name: "flowtory-capabilities", version: "1.0.0" });
function pathOf(input: string, write = false) {
  const target = resolve(root, input);
  if (target !== root && !target.startsWith(root + sep))
    throw Error("Path outside the run checkout");
  const rel = relative(root, target);
  if (
    rel.split(sep).some((s) => [".git", ".codex", ".claude"].includes(s)) ||
    /(^|\/)\.env($|\.(?!example$|sample$))/.test(rel)
  )
    throw Error("Sensitive path is not available to the agent");
  let parent = dirname(target);
  if (write) {
    while (!existsSync(parent)) parent = dirname(parent);
  }
  const checked = realpathSync(write && !existsSync(target) ? parent : target);
  if (checked !== root && !checked.startsWith(root + sep))
    throw Error("Symlink leaves the checkout");
  return target;
}
async function traced(
  name: string,
  args: unknown,
  fn: () => unknown | Promise<unknown>,
) {
  const start = Date.now();
  try {
    const value = await fn();
    appendFileSync(
      config.trace,
      JSON.stringify({
        type: "tool.called",
        name,
        args,
        durationMs: Date.now() - start,
        status: "succeeded",
        at: new Date().toISOString(),
      }) + "\n",
      { mode: 0o600 },
    );
    return {
      content: [
        {
          type: "text" as const,
          text: typeof value === "string" ? value : JSON.stringify(value),
        },
      ],
    };
  } catch (e) {
    appendFileSync(
      config.trace,
      JSON.stringify({
        type: "tool.called",
        name,
        args,
        status: "failed",
        error: (e as Error).message,
        at: new Date().toISOString(),
      }) + "\n",
    );
    return {
      isError: true,
      content: [{ type: "text" as const, text: (e as Error).message }],
    };
  }
}
const enabled = (tool: string) => config.enabledTools?.includes(tool) ?? true;
if (enabled("read_artifact") && config.artifactRoot && config.artifacts?.length)
  server.registerTool(
    "read_artifact",
    {
      description:
        "Read an immutable, digest-checked report or diff explicitly supplied to this step. General filesystem access is not granted.",
      annotations: { readOnlyHint: true },
      inputSchema: {
        id: z.string(),
        offset: z.number().int().nonnegative().default(0),
        limit: z.number().int().positive().max(50000).default(20000),
      },
    },
    (args) =>
      traced("read_artifact", args, () => {
        const entry = config.artifacts?.find((a) => a.id === args.id);
        if (!entry) throw Error("Artifact is outside this step context");
        const base = realpathSync(config.artifactRoot!),
          file = realpathSync(resolve(base, entry.relativePath));
        if (
          !file.startsWith(base + sep) ||
          !statSync(file).isFile() ||
          statSync(file).size > 2 * 1024 * 1024
        )
          throw Error("Invalid artifact reference");
        const content = readFileSync(file);
        if (createHash("sha256").update(content).digest("hex") !== entry.digest)
          throw Error("Artifact digest changed");
        return content
          .toString("utf8")
          .slice(args.offset, args.offset + args.limit);
      }),
  );
if (enabled("read_file"))
  server.registerTool(
    "read_file",
    {
      annotations: { readOnlyHint: true },
      description:
        "Read a UTF-8 file inside this run checkout. Sensitive configuration paths are excluded.",
      inputSchema: {
        path: z.string(),
        offset: z.number().int().nonnegative().default(0),
        limit: z.number().int().positive().max(50000).default(20000),
      },
    },
    (args) =>
      traced("read_file", args, () =>
        readFileSync(pathOf(args.path), "utf8").slice(
          args.offset,
          args.offset + args.limit,
        ),
      ),
  );
if (enabled("list_files"))
  server.registerTool(
    "list_files",
    {
      annotations: { readOnlyHint: true },
      description: "List tracked and non-ignored source files.",
      inputSchema: {},
    },
    (args) =>
      traced("list_files", args, async () => {
        const r = await processes.run(
          "gateway",
          ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
          { cwd: root },
        );
        if (r.error) throw Error(r.stderr);
        return r.stdout.slice(0, 60000);
      }),
  );
if (enabled("search"))
  server.registerTool(
    "search",
    {
      annotations: { readOnlyHint: true },
      description: "Search text in tracked and non-ignored source files.",
      inputSchema: {
        text: z.string().min(1),
        maxResults: z.number().int().positive().max(100).default(30),
      },
    },
    (args) =>
      traced("search", args, async () => {
        const r = await processes.run(
          "gateway",
          [
            "git",
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
          ],
          { cwd: root },
        );
        const results: string[] = [];
        for (const name of r.stdout.split("\0").filter(Boolean)) {
          try {
            const file = pathOf(name);
            if (statSync(file).size > 1000000) continue;
            const lines = readFileSync(file, "utf8").split("\n");
            for (let i = 0; i < lines.length; i++)
              if (lines[i].includes(args.text)) {
                results.push(`${name}:${i + 1}: ${lines[i]}`);
                if (results.length >= args.maxResults) return results;
              }
          } catch {}
        }
        return results;
      }),
  );
if (config.write && enabled("write_file"))
  server.registerTool(
    "write_file",
    {
      description:
        "Write a complete UTF-8 file inside the isolated checkout. Cannot modify Git metadata or credentials.",
      inputSchema: { path: z.string(), content: z.string().max(1000000) },
    },
    (args) =>
      traced(
        "write_file",
        { path: args.path, size: args.content.length },
        () => {
          const target = pathOf(args.path, true);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, args.content);
          return "File written in isolated checkout";
        },
      ),
  );
if (config.commands.length && enabled("run_approved_command"))
  server.registerTool(
    "run_approved_command",
    {
      description:
        "Execute exactly one of the user-confirmed argv arrays; no shell interpretation.",
      inputSchema: { argv: z.array(z.string()).min(1) },
    },
    (args) =>
      traced("run_approved_command", args, async () => {
        if (
          !config.commands.some(
            (a) => JSON.stringify(a) === JSON.stringify(args.argv),
          )
        )
          throw Error("Command is outside the approved list");
        return processes.run("gateway", args.argv, {
          cwd: root,
          timeoutMs: 300000,
        });
      }),
  );
if (config.bindings.length && enabled("call_mcp"))
  server.registerTool(
    "call_mcp",
    {
      description:
        "Call a tool on one of the explicitly bound MCP servers. Only the listed server/tool pairs are available: " +
        JSON.stringify(config.bindings),
      inputSchema: {
        serverId: z.string(),
        tool: z.string(),
        arguments: z.record(z.string(), z.unknown()).default({}),
      },
    },
    (args) =>
      traced("mcp." + args.serverId + "." + args.tool, args, async () => {
        if (
          !config.bindings.some(
            (b) => b.serverId === args.serverId && b.tools.includes(args.tool),
          )
        )
          throw Error("MCP tool is outside the agent binding");
        const spec = config.mcpServers.find((s) => s.id === args.serverId);
        if (!spec) throw Error("MCP server is unavailable");
        const tool = (await mcp.tools(spec)).find((t) => t.name === args.tool);
        if (tool?.annotations?.readOnlyHint !== true)
          throw Error(
            "AI MCP access is read-only. Use an explicit mcp.call step with an operation approval for external side effects.",
          );
        return mcp.call(
          spec,
          args.tool,
          args.arguments,
          new AbortController().signal,
        );
      }),
  );
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    processes.close();
    void mcp.close().finally(() => process.exit(0));
  });
await server.connect(new StdioServerTransport());
