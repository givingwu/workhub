import { inspectAgy, runAgy } from "./local/agy.ts";
import { LocalCli, inspectCli, type Probe } from "./local/cli.ts";
import type { ProcessManager } from "./local/process.mts";
import type { ToolCommands } from "./tools/node-commands.mts";
import { coordinator } from "./cloud/coordinator.ts";
import { isManagedAgent } from "@workhub/contracts/cloud";
import { managedRuntime } from "./cloud/qoder.mts";
import type { Runtime, RuntimeInput } from "./types.ts";
export function inspectRuntime(
  kind: string,
  exec: Probe,
  discoveryOnly = false,
) {
  switch (kind) {
    case "agy":
      return inspectAgy(exec, discoveryOnly);
    case "qoder":
    case "claude-managed":
      return managedRuntime(kind).inspect();
    case "codex":
    case "claude":
      return inspectCli(kind, exec);
    default:
      throw Error("Unsupported runtime");
  }
}
export class AiAdapter implements Runtime {
  private readonly local: Runtime;
  private readonly process: ProcessManager;
  constructor(process: ProcessManager, commands: ToolCommands) {
    this.process = process;
    this.local = new LocalCli(process, commands);
  }
  run(input: RuntimeInput) {
    if (input.agent.runtime === "agy") return runAgy(this.process, input);
    return (
      isManagedAgent(input.agent.runtime) ||
      input.agent.runtime.startsWith("llm:")
        ? coordinator
        : this.local
    ).run(input);
  }
}
