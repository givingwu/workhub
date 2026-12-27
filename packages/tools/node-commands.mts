import { fileURLToPath } from "node:url";

type Command = { command: string; args: string[] };
export interface ToolCommands {
  environment(): Command;
  gateway(configPath: string): Command;
}

// Only this adapter assumes the host executable can run source files.
export const nodeCommands: ToolCommands = {
  environment: () => ({
    command: process.execPath,
    args: [fileURLToPath(new URL("./environment.mts", import.meta.url))],
  }),
  gateway: (configPath) => ({
    command: process.execPath,
    args: [
      fileURLToPath(new URL("./gateway.mts", import.meta.url)),
      configPath,
    ],
  }),
};
