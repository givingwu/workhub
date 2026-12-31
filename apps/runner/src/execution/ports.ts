import type { Repository } from "@workhub/providers/git";
import type { AiAdapter } from "@workhub/runtime";
import type { McpConnections } from "@workhub/runtime/mcp";
import type { ProcessManager } from "@workhub/runtime/process";
import type { RunMonitor } from "./monitor.ts";
import type { RunJournal } from "./journal.ts";

export interface ApprovalPorts {
  repository: Pick<Repository, "snapshot">;
  journal: Pick<RunJournal, "event">;
}
export interface CheckPorts extends ApprovalPorts {
  monitor?: RunMonitor;
  processes: Pick<ProcessManager, "run">;
  journal: Pick<RunJournal, "event" | "artifact" | "processArtifact">;
}
export interface SkillPorts extends CheckPorts {
  runMcp: Map<string, McpConnections>;
}
export interface DispatchPorts {
  monitor?: RunMonitor;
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
