import type { RuntimeInfo } from "./capabilities.ts";

interface LegacyAgent {
  id: string;
  role?: string | null;
  version?: number | null;
  name?: string | null;
  purpose?: string;
  instructions?: string | null;
  runtime?: string | object;
  timeout?: number;
  model?: string;
  writes?: string;
  tools?: unknown[] | null;
  conditionalTools?: string[] | null;
  available?: boolean | null;
  approval?: string | null;
  writeScope?: string | null;
}
interface LegacyWorkflow {
  id?: string;
  revision?: number | string;
  executionMode?: string;
  agents?: LegacyAgent[];
  steps?: {
    id: string;
    type: string;
    agentId?: string;
    capabilityProfile?: string;
  }[];
  maxAssignments?: number;
  reactPolicy?: {
    deciderAgentId?: string;
    maxCycles?: number;
    maxStepRepeats?: number;
    maxConsecutiveFailures?: number;
  };
}
interface SavedPlan {
  steps?: { kind: string; botId?: string | null; botVersion?: number | null }[];
  candidates?: LegacyAgent[];
  schemaVersion?: number;
  mode?: string;
  workflowId?: string;
  revision?: string | number;
  budget?: {
    cycles: number | null;
    repeats: number | null;
    failures: number | null;
  };
}
// History must never borrow permissions or availability from the current Runner.
export function historicalPlan(
  saved: SavedPlan | null | undefined,
  workflow: LegacyWorkflow = {},
  runtime?: string | RuntimeInfo,
) {
  const agents: LegacyAgent[] = workflow.agents ?? [];
  const policy = workflow.reactPolicy;
  const steps =
    saved?.steps ??
    (workflow.steps ?? []).map((s) => ({
      id: s.id,
      kind: s.type,
      botId: s.agentId ?? null,
      botVersion: agents.find((a) => a.id === s.agentId)?.version ?? null,
      permission: s.capabilityProfile ?? null,
    }));
  const candidates = (saved?.candidates ?? agents)
    .filter(
      (a) =>
        a.id &&
        a.id !== policy?.deciderAgentId &&
        !["main-agent", "decider"].includes(a.id),
    )
    .map((a) => {
      const frozen = agents.find((b) => b.id === a.id);
      const type = steps.find((s) => s.botId === a.id)?.kind;
      const role =
        a.role ??
        frozen?.role ??
        {
          "ai.implementation": "fix",
          "ai.verification": "review",
          "ai.analysis": "research",
        }[type ?? ""];
      const recorded = typeof a.runtime === "object" ? a.runtime : null;
      return {
        ...(saved?.candidates ? a : {}),
        id: a.id,
        role: role ?? null,
        name: a.name ?? frozen?.name ?? null,
        version: a.version ?? frozen?.version ?? null,
        instructions: a.instructions ?? frozen?.purpose ?? null,
        runtime: recorded ?? {
          kind: frozen?.runtime ?? null,
          version: runtime ?? null,
          timeoutMinutes: frozen?.timeout ?? null,
          model: frozen?.model ?? null,
        },
        // Legacy agent.tools describes configured integrations, not effective gateway tools.
        tools: saved?.candidates ? (a.tools ?? null) : null,
        conditionalTools: saved?.candidates
          ? (a.conditionalTools ?? null)
          : null,
        available: a.available ?? null,
        approval: a.approval ?? null,
        writeScope: a.writeScope ?? frozen?.writes ?? null,
      };
    });
  return {
    ...saved,
    schemaVersion: saved?.schemaVersion ?? 1,
    mode:
      saved?.mode ??
      (workflow.executionMode === "react" ? "autonomous" : "step-bindings"),
    workflowId: saved?.workflowId ?? workflow.id,
    revision: saved?.revision ?? workflow.revision,
    steps,
    candidates,
    budget: saved?.budget ?? {
      cycles: workflow.maxAssignments ?? policy?.maxCycles ?? null,
      repeats: policy?.maxStepRepeats ?? null,
      failures: policy?.maxConsecutiveFailures ?? null,
    },
  };
}
