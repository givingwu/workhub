import type { Repository } from "@workhub/providers/git";
import type { AiAdapter } from "@workhub/runtimes";
import type { McpConnections } from "@workhub/tools/mcp";
import type { ProcessManager } from "@workhub/tools/process";
import type { RunJournal } from "./journal.ts";

export interface ApprovalPorts {
  repository: Pick<Repository, "snapshot">;
  journal: Pick<RunJournal, "event">;
}
export interface CheckPorts extends ApprovalPorts {
  processes: Pick<ProcessManager, "run">;
  journal: Pick<RunJournal, "event" | "artifact" | "processArtifact">;
}
export interface SkillPorts extends CheckPorts {
  runMcp: Map<string, McpConnections>;
}
export interface DispatchPorts {
  root: string;
  ai: Pick<AiAdapter, "run">;
  repository: Pick<Repository, "snapshot" | "stack">;
  journal: Pick<
    RunJournal,
    "event" | "artifact" | "processArtifact" | "validateEvidenceArtifacts"
  >;
}
export interface ExecutionPorts
  extends SkillPorts, Pick<DispatchPorts, "ai" | "root"> {
  repository: Pick<Repository, "snapshot" | "stack" | "diff" | "checkout">;
  journal: RunJournal;
}
