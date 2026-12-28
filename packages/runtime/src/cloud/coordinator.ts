import { ModelDirectory } from "./cloud.ts";
import { isManagedAgent } from "@workhub/contracts/cloud";
import { managedRuntime } from "./qoder.mts";
import type { Runtime, RuntimeInput } from "../types.ts";
export const coordinator: Runtime = {
  async run(input: RuntimeInput) {
    const { agent } = input;
    if (!isManagedAgent(agent.runtime) && !agent.runtime.startsWith("llm:"))
      throw Error("QODER_POLICY");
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
      throw Error(agent.runtime === "qoder" ? "QODER_POLICY" : "CLOUD_POLICY");
    const signal = AbortSignal.any([
      input.signal,
      AbortSignal.timeout(agent.timeout * 60000),
    ]);
    if (!isManagedAgent(agent.runtime))
      return new ModelDirectory().run(
        agent.runtime,
        agent.cloudTarget,
        input.prompt,
        signal,
      );
    return managedRuntime(agent.runtime).run(
      input.prompt,
      agent.cloudTarget,
      signal,
    );
  },
};
