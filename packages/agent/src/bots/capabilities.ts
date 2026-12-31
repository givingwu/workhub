import type { BotEntry, Role, CatalogStore } from "./roster.ts";
import type { AgentDef, WorkflowDef } from "@workhub/contracts";
import { historicalPlan } from "./historical-plan.ts";
import { bindings } from "./discovery.ts";
import { digest } from "../workflow/workflow.mts";
import { botRole, scopedTools } from "./bot-tools.mts";
import { policy } from "@workhub/contracts/tools";
import { check } from "@workhub/contracts/errors";
import { roster, saveRoster, problem, roles } from "./roster.ts";

export type RuntimeInfo = Partial<
  Record<BotEntry["runtime"], { version: string; reason?: string | null }>
>;
type Runtime = string | RuntimeInfo | undefined;
type CapabilityAgentWithRole = CapabilityAgent & { role?: Role };
type CapabilityAgent = Pick<
  AgentDef,
  "id" | "name" | "purpose" | "writes" | "timeout"
> &
  Partial<Pick<AgentDef, "runtime" | "model" | "version" | "reactTools">> & {
    skills?: { id: string; name: string }[];
    mcpBindings?: { serverId: string; tools: string[] }[];
  };

export { historicalPlan };

export { roles };
export function settings(store: CatalogStore, account: unknown) {
  const editor = roster(store, account);
  const selected = Object.fromEntries(
    roles.map((role) => [
      role,
      editor.entries.find(
        (b) => b.id === editor.bindings[role] && b.role === role,
      ),
    ]),
  );
  return {
    coordinator: editor.coordinator,
    ...projectCatalog({
      entries: editor.entries,
      bindings: Object.fromEntries(roles.map((role) => [role, selected[role]])),
    }),
    flowRuntime: (store.get("flowRuntime:" + digest(account)) ??
      "codex") as import("@workhub/contracts/cloud").Coordinator,
    editor,
    selected,
  };
}
export function projectCatalog({
  entries,
  bindings,
}: {
  entries: Array<{
    id: string;
    version: number;
    role: string;
    instructions: string;
    name?: string;
  }>;
  bindings: Partial<Record<Role, { id: string; version: number }>>;
}) {
  const bots = {} as Record<Role, string>,
    names: Partial<Record<Role, string>> = {},
    versions = {} as Record<Role, number>;
  for (const role of roles) {
    const bot = entries.find(
      (b) =>
        b.id === bindings[role]?.id &&
        b.version === bindings[role]?.version &&
        b.role === role,
    );
    bots[role] = bot?.instructions ?? "";
    if (bot?.name) names[role] = bot.name;
    versions[role] = bot?.version ?? 1;
  }
  return { bots, names, versions };
}
export function saveSettings(
  store: CatalogStore,
  account: unknown,
  input: {
    editor?: unknown;
    names?: Partial<Record<Role, string>>;
    bots?: Partial<Record<Role, string>>;
  },
) {
  const previous = settings(store, account);
  const editor = structuredClone(previous.editor);
  if (!input.editor) {
    check(editor.entries.length === roles.length, "BOT_STALE");
    for (const e of editor.entries) {
      e.name = input.names?.[e.role] ?? "";
      e.instructions = input.bots?.[e.role] ?? "";
      check(
        typeof e.instructions === "string" && e.instructions.trim(),
        "BOT_CONFIG",
      );
    }
  }
  saveRoster(store, account, previous.editor, input.editor ?? editor);
  return settings(store, account);
}
function capability(
  agent: CapabilityAgent,
  role: Role,
  runtime: Runtime,
  reason?: string | null,
) {
  const tools = scopedTools({ ...agent, role }, botRole({ ...agent, role }));
  const writable = tools.includes("write_file");
  const unavailable = !agent.purpose?.trim() ? "BOT_CONFIG" : reason;
  return {
    id: agent.id,
    role,
    version: agent.version,
    name: agent.name,
    instructions: agent.purpose,
    runtime: {
      kind: agent.runtime,
      version:
        typeof runtime === "object"
          ? runtime?.[agent.runtime ?? "codex"]?.version
          : runtime,
      model: agent.model || null,
      timeoutMinutes: agent.timeout,
    },
    skills: agent.skills?.map((s) => ({ id: s.id, name: s.name })) || [],
    mcp:
      agent.mcpBindings?.map((b) => ({
        serverId: b.serverId,
        tools: b.tools,
      })) || [],
    tools: tools.filter((tool) => tool !== "read_artifact"),
    conditionalTools: tools.filter((tool) => tool === "read_artifact"),
    writeScope: writable ? "worktree" : "none",
    approval: writable ? "each-write-step" : "read-only",
    available: !unavailable,
    reason: unavailable || null,
  };
}
export function describe(b: BotEntry, info: RuntimeInfo) {
  const rt = info[b.runtime];
  return capability(
    {
      ...b,
      name: b.name || b.role[0].toUpperCase() + b.role.slice(1) + " Bot",
      purpose: b.instructions,
      timeout: policy.timeoutMinutes,
      writes: b.role === "fix" ? "worktree" : "none",
      skills: b.skills.map((id) => ({ id, name: id })),
      mcpBindings: bindings(b.mcp),
    },
    b.role,
    rt?.version,
    (!b.enabled ? "BOT_DISABLED" : problem(b)) || rt?.reason,
  );
}
export function catalog(
  config: ReturnType<typeof settings>,
  runtime: string,
  reason: string | null,
  info: RuntimeInfo = { codex: { version: runtime, reason } },
) {
  return roles.map((role) => {
    const b = config.selected[role];
    if (b)
      return b.enabled
        ? describe(b, info)
        : { ...describe(b, info), reason: "BOT_BINDING" };
    return {
      ...describe(
        {
          id: config.editor.bindings[role],
          version: 0,
          enabled: false,
          role,
          name: role,
          instructions: "",
          skills: [],
          mcp: [],
          runtime: "codex",
        },
        info,
      ),
      reason: "BOT_BINDING",
      tools: [],
      conditionalTools: [],
    };
  });
}
type PlanWorkflow = Pick<
  WorkflowDef,
  "id" | "revision" | "maxAssignments" | "executionMode" | "writeFiles"
> & { agents: CapabilityAgentWithRole[] };
function autonomousPlan(workflow: PlanWorkflow, runtime: Runtime) {
  return {
    schemaVersion: 2,
    mode: "autonomous",
    workflowId: workflow.id,
    revision: workflow.revision,
    candidates: workflow.agents
      .filter((a) => a.role && roles.includes(a.role) && a.id !== "main-agent")
      .map((a) => {
        const bot = capability(a, a.role!, runtime);
        if (workflow.writeFiles && bot.writeScope === "worktree")
          bot.approval = "run-scope";
        return bot;
      }),
    steps: [],
    workspace: "isolated-worktree",
    budget: {
      cycles: workflow.maxAssignments ?? policy.maxAssignments,
      repeats: 2,
      failures: 1,
    },
  };
}
export function frozenPlan(
  workflow: PlanWorkflow & { executionMode: "react" },
  runtime: Runtime,
): ReturnType<typeof autonomousPlan>;
export function frozenPlan(
  workflow: PlanWorkflow,
  runtime: Runtime,
): ReturnType<typeof autonomousPlan> | ReturnType<typeof historicalPlan>;
export function frozenPlan(workflow: PlanWorkflow, runtime: Runtime) {
  if (workflow.executionMode === "react")
    return autonomousPlan(workflow, runtime);
  return historicalPlan(null, workflow, runtime);
}
