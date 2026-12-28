import type { ProcessLog } from "./local/process.mts";
import type { ExecutionAgent, McpDef } from "@workhub/contracts";
import { type BotToolName } from "@workhub/contracts/tools";
export interface RuntimeInput {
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
export interface Runtime {
  run(input: RuntimeInput): Promise<AiResult>;
}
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
