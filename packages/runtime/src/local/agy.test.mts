import { it, expect, vi } from "vitest";
import { existsSync } from "node:fs";
import { AiAdapter, inspectRuntime } from "../ai.mts";
import { ProcessManager } from "./process.mts";
import { nodeCommands } from "../tools/node-commands.mts";
import type { RuntimeInput } from "../types.ts";

it("checks AGY models only on selection or preflight", async () => {
  const exec = vi
    .fn()
    .mockResolvedValueOnce("1.6.7\n")
    .mockResolvedValueOnce("1.6.7")
    .mockRejectedValue(Error("offline"));
  expect((await inspectRuntime("agy", exec, true)).version).toBe("1.6.7");
  expect(exec).toHaveBeenCalledTimes(1);
  expect((await inspectRuntime("agy", exec)).reason).toBe("AGY_LOGIN");
  expect(exec.mock.calls[2][1]).toEqual(["models"]);
  expect((await inspectRuntime("agy", exec)).reason).toBe("AGY_MISSING");
});

const task = {
  agent: {
    id: "main-agent",
    runtime: "agy",
    context: "read-only",
    writes: "none",
    tools: [],
    skills: [],
    mcpBindings: [],
    allowlist: [],
    timeout: 1,
  },
  schema: { type: "object" },
  runId: "run-test",
  signal: new AbortController().signal,
  write: false,
  commands: [],
  servers: [],
  gatewayTools: [],
  prompt: "private\nrequest",
} as unknown as RuntimeInput;
it("rejects Bot execution, write access and tools before launching AGY", async () => {
  const manager = new ProcessManager();
  const run = vi.spyOn(manager, "run");
  const ai = new AiAdapter(manager, nodeCommands);
  for (const patch of [
    { agent: { ...task.agent, id: "bot-001" } },
    { write: true },
    { gatewayTools: undefined },
    { commands: [["pwd"]] },
  ]) {
    await expect(ai.run({ ...task, ...patch })).rejects.toThrow("AGY_POLICY");
  }
  expect(run).not.toHaveBeenCalled();
});
it("keeps only the structured decision and stops on unexpected tool events", async () => {
  const manager = new ProcessManager();
  const ai = new AiAdapter(manager, nodeCommands);
  let dir = "";
  const decision = { action: "stop", assignment: "", reason: "done" };
  const run = vi
    .spyOn(manager, "run")
    .mockImplementation(async (_, args, opts) => {
      dir = opts.cwd;
      expect(args.join(" ")).not.toContain("private");
      expect(JSON.parse(opts.stdin!).message.content).toBe(task.prompt);
      expect(opts.attemptId).toBeUndefined();
      opts.onLine!(
        JSON.stringify({
          event: "step_update",
          step_update: { step_type: "agent_response", text: "private" },
        }),
      );
      opts.onLine!(
        JSON.stringify({
          event: "result",
          result: { status: "SUCCESS", structured_output: decision },
        }),
      );
      return {
        code: 0,
        error: false,
        reason: null,
        stdout: "private",
        stderr: "",
      };
    });
  expect((await ai.run(task)).raw).toBe(JSON.stringify(decision));
  expect(existsSync(dir)).toBe(false);
  run.mockImplementationOnce(async (_, __, opts) => {
    opts.onLine!(
      JSON.stringify({
        event: "step_update",
        step_update: { step_type: "run_command" },
      }),
    );
    throw Error("not stopped");
  });
  await expect(ai.run(task)).rejects.toThrow("AGY_PROTOCOL");
});
