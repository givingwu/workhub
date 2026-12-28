import type { ExecutionAgent, McpDef } from "@workhub/contracts/contracts.mts";
import { type BotToolName } from "@workhub/contracts/tools.mts";
import type { ToolCommands } from "@workhub/tools/node-commands.mts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
export interface AiInput {
  runId: string;
  attemptId: string;
  cwd: string;
  attemptDir: string;
  prompt: string;
  agent: ExecutionAgent;
  gatewayTools?: BotToolName[];
  write: boolean;
  writeFiles?: string[];
  commands: string[][];
  servers: McpDef[];
  artifactRoot?: string;
  artifacts?: { id: string; relativePath: string; digest: string }[];
  signal: AbortSignal;
  schema?: unknown;
  onEvent: (type: string, message: string, payload?: unknown) => void;
}
type CommandInput = Pick<
  AiInput,
  "agent" | "attemptDir" | "cwd" | "write" | "writeFiles" | "schema"
>;
type Gateway = ReturnType<ToolCommands["gateway"]>;
export function codexArgs(
  input: CommandInput,
  gateway: Gateway,
  enabledTools: readonly string[],
  images: readonly { path: string }[],
) {
  const argv = [
    "codex",
    "-a",
    "never",
    "exec",
    "--ignore-user-config",
    "--ignore-rules",
    "--json",
    "--ephemeral",
    ...(input.cwd === input.attemptDir ? ["--skip-git-repo-check"] : []),
    "--sandbox",
    input.write && !input.writeFiles ? "workspace-write" : "read-only",
    "-C",
    input.cwd,
    "--disable",
    "shell_tool",
    "--disable",
    "multi_agent",
    "--disable",
    "apps",
    "--disable",
    "browser_use",
    "--disable",
    "image_generation",
    "-c",
    `mcp_servers={flowtory={default_tools_approval_mode="approve",command=${JSON.stringify(gateway.command)},args=${JSON.stringify(gateway.args)},enabled_tools=${JSON.stringify(enabledTools)}}}`,
  ];
  for (const image of images) argv.push("--image", image.path);
  if (input.agent.model) argv.push("-m", input.agent.model);
  if (input.schema) {
    const path = join(input.attemptDir, "response.schema.json");
    writeFileSync(path, JSON.stringify(input.schema));
    argv.push("--output-schema", path);
  }
  argv.push("-");
  return argv;
}
export function claudeArgs(
  input: CommandInput,
  gateway: Gateway,
  withImages: boolean,
) {
  const cfg = join(input.attemptDir, "claude-mcp.json");
  writeFileSync(
    cfg,
    JSON.stringify({
      mcpServers: {
        flowtory: gateway,
      },
    }),
    { mode: 0o600 },
  );
  const argv = [
    "claude",
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--mcp-config",
    cfg,
    "--tools",
    "",
    "--permission-mode",
    "dontAsk",
    "--allowedTools",
    "mcp__flowtory__*",
  ];
  if (withImages) argv.push("--input-format", "stream-json");
  if (input.agent.model) argv.push("--model", input.agent.model);
  if (input.schema) argv.push("--json-schema", JSON.stringify(input.schema));
  return argv;
}
