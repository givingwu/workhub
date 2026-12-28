import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ToolCommands } from "@workhub/tools/node-commands.mts";
import { BotTool, type BotToolName } from "@workhub/contracts/tools.mts";
import type { ExecutionAgent, McpDef } from "@workhub/contracts/contracts.mts";
import type { ProcessLog, ProcessManager } from "@workhub/tools/process.mts";
import { qoder } from "./qoder.mts";
export interface AiResult {
  processLog?: ProcessLog;
  text: string;
  raw: string;
  calls: unknown[];
}
export class AiRuntimeFailure extends Error {
  readonly partial: AiResult;
  constructor(message: string, partial: AiResult) {
    super(message);
    this.name = "AiRuntimeFailure";
    this.partial = partial;
  }
}
export class AiAdapter {
  private process: ProcessManager;
  private commands: ToolCommands;
  constructor(process: ProcessManager, commands: ToolCommands) {
    this.commands = commands;
    this.process = process;
  }
  async run(input: {
    runId: string;
    attemptId: string;
    cwd: string;
    attemptDir: string;
    prompt: string;
    agent: ExecutionAgent;
    gatewayTools?: BotToolName[];
    write: boolean;
    commands: string[][];
    servers: McpDef[];
    artifactRoot?: string;
    artifacts?: { id: string; relativePath: string; digest: string }[];
    signal: AbortSignal;
    schema?: unknown;
    onEvent: (type: string, message: string, payload?: unknown) => void;
  }): Promise<AiResult> {
    const { agent } = input;
    if (agent.runtime === "qoder") {
      if (
        agent.id !== "main-agent" ||
        input.write ||
        !agent.cloudTarget ||
        input.gatewayTools?.length !== 0 ||
        input.commands.length ||
        input.servers.length ||
        agent.mcpBindings.length ||
        agent.tools.length ||
        agent.skills.length ||
        input.artifacts?.length
      )
        throw Error("QODER_POLICY");
      return qoder.run(
        input.prompt,
        agent.cloudTarget,
        AbortSignal.any([
          input.signal,
          AbortSignal.timeout(agent.timeout * 60000),
        ]),
      );
    }
    mkdirSync(input.attemptDir, { recursive: true, mode: 0o700 });
    const trace = join(input.attemptDir, "calls.jsonl"),
      configPath = join(input.attemptDir, "capabilities.json");
    const enabledTools: string[] = (
      input.gatewayTools ?? BotTool.options
    ).filter(
      (tool) =>
        (tool !== "write_file" || input.write) &&
        (tool !== "read_artifact" || input.artifacts?.length),
    );
    if (input.commands.length) enabledTools.push("run_approved_command");
    if (input.agent.mcpBindings.length) enabledTools.push("call_mcp");
    writeFileSync(
      configPath,
      JSON.stringify({
        root: input.cwd,
        enabledTools,
        write: input.write,
        commands: input.commands,
        trace,
        mcpServers: input.servers,
        bindings: input.agent.mcpBindings,
        artifactRoot: input.artifactRoot,
        artifacts: input.artifacts || [],
      }),
      { mode: 0o600 },
    );
    const gateway = this.commands.gateway(configPath);
    let argv: string[];
    let text = "",
      complete = false,
      failed = false;
    let prompt = input.prompt;
    if (input.artifacts?.length && enabledTools.includes("read_artifact"))
      prompt += `\nAvailable immutable report/diff artifact IDs (use read_artifact): ${JSON.stringify(input.artifacts.map((a) => a.id))}`;
    const instructions = input.agent.skills.filter(
      (s) =>
        s.enabled !== false &&
        (!s.execution ||
          s.execution.kind === "instructions" ||
          s.execution.kind === "file"),
    );
    for (const skill of instructions) {
      let content = skill.description;
      if (skill.execution?.kind === "instructions")
        content = skill.execution.text;
      if (skill.execution?.kind === "file")
        content = readFileSync(skill.execution.path, "utf8");
      if (content.length > 60000) throw Error("Skill instructions exceed 60KB");
      prompt += `\n<skill name=${JSON.stringify(skill.name)}>\n${content}\n</skill>`;
      input.onEvent("skill.loaded", skill.name, {
        skillId: skill.id,
        kind: skill.execution?.kind || "instructions",
      });
    }
    const images: { type: string; data: string; path: string }[] = [];
    prompt = prompt.replace(
      /!\[[^\]]*\]\(data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)\)/g,
      (_match, type: string, data: string) => {
        const path = join(
          input.attemptDir,
          `task-image-${images.length}.${type}`,
        );
        writeFileSync(path, Buffer.from(data, "base64"), { mode: 0o600 });
        images.push({ type: `image/${type}`, data, path });
        return `[Task image ${images.length}]`;
      },
    );
    const base = `Task execution context: ${input.cwd}. Only use the flowtory MCP capability tools. Never push, merge, commit, deploy or contact external systems except explicit bound tools. Do not expose credentials. ${input.write ? "Writes are limited to this worktree." : "This is a read-only step."}\nAgent: ${input.agent.name}\n${input.agent.purpose}\n${prompt}`;
    if (input.agent.runtime === "codex") {
      argv = [
        "codex",
        "-a",
        "never",
        "exec",
        "--json",
        "--ephemeral",
        ...(input.cwd === input.attemptDir ? ["--skip-git-repo-check"] : []),
        "--sandbox",
        input.write ? "workspace-write" : "read-only",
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
    } else {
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
      argv = [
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
      if (images.length) argv.push("--input-format", "stream-json");
      if (input.agent.model) argv.push("--model", input.agent.model);
      if (input.schema)
        argv.push("--json-schema", JSON.stringify(input.schema));
    }
    const result = await this.process.run(input.runId, argv, {
      cwd: input.cwd,
      attemptId: input.attemptId,
      envNames:
        input.agent.runtime === "codex"
          ? ["CODEX_HOME", "OPENAI_API_KEY", "OPENAI_BASE_URL"]
          : [
              "ANTHROPIC_API_KEY",
              "ANTHROPIC_AUTH_TOKEN",
              "ANTHROPIC_BASE_URL",
              "CLAUDE_CODE_OAUTH_TOKEN",
              "CLAUDE_CONFIG_DIR",
            ],
      stdin:
        input.agent.runtime !== "codex" && images.length
          ? JSON.stringify({
              type: "user",
              message: {
                role: "user",
                content: [
                  { type: "text", text: base },
                  ...images.map((image) => ({
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: image.type,
                      data: image.data,
                    },
                  })),
                ],
              },
            }) + "\n"
          : base,
      timeoutMs: input.agent.timeout * 60000,
      signal: input.signal,
      onLine: (line) => {
        try {
          const event = JSON.parse(line) as {
            type: string;
            item?: { type: string; text?: string };
            subtype?: string;
            result?: string;
            structured_output?: unknown;
            is_error?: boolean;
          };
          if (event.type === "turn.completed") complete = true;
          if (event.type === "turn.failed" || event.type === "error")
            failed = true;
          if (
            event.type === "item.completed" &&
            event.item?.type === "agent_message"
          )
            text = event.item.text || "";
          if (event.type === "result") {
            complete = !event.is_error;
            failed = !!event.is_error;
            text = event.structured_output
              ? JSON.stringify(event.structured_output)
              : event.result || "";
          }
          if (
            event.type === "item.completed" &&
            event.item?.type !== "reasoning"
          )
            input.onEvent(
              "runtime.item",
              event.item?.type || event.type,
              event.item?.type === "agent_message" ? undefined : event.item,
            );
        } catch {
          /* Non-JSON diagnostics stay in the raw local log. */
        }
      },
    });
    const calls = existsSync(trace)
      ? readFileSync(trace, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as unknown)
      : [];
    for (const c of calls)
      input.onEvent("tool.called", "Capability gateway call", c);
    if (result.error || failed || !complete)
      throw new AiRuntimeFailure(
        `AI runtime failed (${result.reason || result.code || "no completion event"}): ${result.stderr.slice(-500)}`,
        {
          text,
          raw: result.stdout + "\nSTDERR\n" + result.stderr,
          calls,
          processLog: result.log,
        },
      );
    return {
      text,
      raw: result.stdout + "\nSTDERR\n" + result.stderr,
      calls,
      processLog: result.log,
    };
  }
}
