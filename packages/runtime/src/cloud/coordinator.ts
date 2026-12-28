import { qoder } from "./qoder.mts";
import type { Runtime, RuntimeInput } from "../types.ts";
export const coordinator: Runtime = {
  async run(input: RuntimeInput) {
    const { agent } = input;
    if (agent.runtime !== "qoder") throw Error("QODER_POLICY");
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
  },
};
