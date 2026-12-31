import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { Probe } from "./cli.ts";
import type { ProcessManager } from "./process.mts";
import type { RuntimeInput, AiResult } from "../types.ts";

function executable() {
  const local = join(homedir(), ".local", "bin", "agy");
  return existsSync(local) ? local : "agy";
}

export async function inspectAgy(exec: Probe, discoveryOnly = false) {
  const file = executable();
  const version = await exec(file, ["--version"])
    .then((v) => v.trim())
    .catch(() => "");
  if (!version) return { version, reason: "AGY_MISSING" };
  if (!discoveryOnly) {
    const models = await exec(file, ["models"]).catch(() => "");
    if (!models.trim()) return { version, reason: "AGY_LOGIN" };
  }
  return { version, reason: null };
}

const settings = {
  permissions: {
    deny: [
      "read_file(*)",
      "write_file(*)",
      "read_url(*)",
      "execute_url(*)",
      "command(*)",
      "mcp(*)",
    ],
  },
};
export async function runAgy(
  manager: ProcessManager,
  input: RuntimeInput,
): Promise<AiResult> {
  const { agent, signal } = input;
  if (
    agent.id !== "main-agent" ||
    agent.context !== "read-only" ||
    agent.writes !== "none" ||
    agent.cloudTarget ||
    input.write ||
    input.writeFiles?.length ||
    input.gatewayTools?.length !== 0 ||
    input.commands.length ||
    input.servers.length ||
    agent.mcpBindings.length ||
    agent.tools.length ||
    agent.skills.length ||
    agent.allowlist.length ||
    input.artifacts?.length ||
    !input.schema
  )
    throw Error("AGY_POLICY");
  signal.throwIfAborted();
  const cwd = mkdtempSync(join(tmpdir(), "workhub-agy-"));
  try {
    let text = "";
    // One NDJSON turn. Keep the task off argv and the private event stream out of run artifacts.
    const result = await manager.run(
      input.runId,
      [
        executable(),
        "--no-server",
        "--sandbox",
        "--disable-slash-commands",
        "--settings",
        JSON.stringify(settings),
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--json-schema",
        JSON.stringify(input.schema),
        "--print",
        "",
      ],
      {
        cwd,
        signal,
        timeoutMs: agent.timeout * 60000,
        stdin:
          JSON.stringify({
            event: "user",
            message: { role: "user", content: input.prompt },
          }) + "\n",
        onLine(line) {
          if (!line.trim()) return;
          const frame = JSON.parse(line);
          if (text) throw Error("AGY_PROTOCOL");
          if (
            frame.event === "init" &&
            frame.init?.permission_mode === "request-review"
          )
            return;
          if (
            frame.event === "step_update" &&
            ["user_input", "agent_response", "finish"].includes(
              frame.step_update?.step_type,
            )
          )
            return;
          if (
            frame.event === "result" &&
            frame.result?.status === "SUCCESS" &&
            frame.result.structured_output
          ) {
            text = JSON.stringify(frame.result.structured_output);
            return;
          }
          throw Error("AGY_PROTOCOL");
        },
      },
    );
    signal.throwIfAborted();
    if (result.reason === "timeout") throw Error("AGY_TIMEOUT");
    if (result.error || result.code !== 0 || result.reason || !text)
      throw Error("AGY_FAILED");
    return { text, raw: text, calls: [] };
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
}
