import { claudeArgs, codexArgs } from "./cli-arguments.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ToolCommands } from "../tools/node-commands.mts";
import { pstackDigest } from "@workhub/contracts/pstack";
import { BotTool } from "@workhub/contracts/tools";
import type { ProcessManager } from "./process.mts";
import {
  AiRuntimeFailure,
  type Runtime,
  type AiResult,
  type RuntimeInput,
} from "../types.ts";
export type Probe = (file: string, args: string[]) => Promise<string>;
export async function inspectCli(kind: "claude" | "codex", exec: Probe) {
  if (kind === "claude") {
    const version = await exec("claude", ["--version"])
      .then((s) => s.trim())
      .catch(() => "");
    if (!version) return { version, reason: "CLAUDE_MISSING" };
    return exec("claude", ["auth", "status"])
      .then(() => ({ version, reason: null }))
      .catch(() => ({ version, reason: "CLAUDE_LOGIN" }));
  }
  const version = await exec("codex", ["--version"])
    .then((v) => v.trim())
    .catch(() => "");
  if (!version) return { version, reason: "CODEX_MISSING" };
  try {
    await exec("codex", ["login", "status"]);
    return { version, reason: null };
  } catch {
    return { version, reason: "CODEX_LOGIN" };
  }
}
export class LocalCli implements Runtime {
  private process: ProcessManager;
  private commands: ToolCommands;
  constructor(process: ProcessManager, commands: ToolCommands) {
    this.commands = commands;
    this.process = process;
  }
  async run(input: RuntimeInput): Promise<AiResult> {
    if (input.agent.runtime !== "codex" && input.agent.runtime !== "claude")
      throw Error("Unsupported local runtime");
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
    const pstack = input.agent.skills.filter(
      (s) => s.enabled !== false && s.id.startsWith("pstack:"),
    );
    if (pstack.length) {
      if (
        !pstack.every(
          (s) =>
            s.execution?.kind === "instructions" &&
            s.execution.text.startsWith(
              "Workhub pstack " + pstackDigest + "\n",
            ),
        )
      )
        throw Error("pstack bundle changed since preview");
      enabledTools.push("read_pstack");
    }
    if (input.commands.length) enabledTools.push("run_approved_command");
    if (input.agent.mcpBindings.length) enabledTools.push("call_mcp");
    writeFileSync(
      configPath,
      JSON.stringify({
        root: input.cwd,
        enabledTools,
        pstack: pstack.length ? pstackDigest : undefined,
        pstackRole: pstack.length ? input.agent.role : undefined,
        write: input.write,
        writeFiles: input.writeFiles,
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
      prompt += `\n<skill name=${JSON.stringify(skill.name)} id=${JSON.stringify(skill.id)}>\n${content}\n</skill>`;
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
    const base = `Task execution context: ${input.cwd}. Only use the flowtory MCP capability tools. Never push, merge, commit, deploy or contact external systems except explicit bound tools. Do not expose credentials. ${input.writeFiles ? "Use write_file only for these paths: " + JSON.stringify(input.writeFiles) : input.write ? "Writes are limited to this worktree." : "This is a read-only step."}\nAgent: ${input.agent.name}\n${input.agent.purpose}\n${prompt}`;
    const argv =
      input.agent.runtime === "codex"
        ? codexArgs(input, gateway, enabledTools, images)
        : claudeArgs(input, gateway, images.length > 0);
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
