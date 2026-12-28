import { digest } from "./workflow.mts";
import { botRole, scopedTools } from "./bot-tools.mts";
import { policy } from "@workhub/contracts/tools.mts";

import { check } from "@workhub/contracts/errors.mjs";

import { roster, saveRoster, problem, roles } from "./roster.mjs";
export { roles };
export function settings(store, account) {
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
    ...projectCatalog({
      entries: editor.entries,
      bindings: Object.fromEntries(roles.map((role) => [role, selected[role]])),
    }),
    flowRuntime: store.get("flowRuntime:" + digest(account)) ?? "codex",
    editor,
    selected,
  };
}
export function projectCatalog({ entries, bindings }) {
  const bots = {},
    names = {},
    versions = {};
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
export function saveSettings(store, account, input) {
  const previous = settings(store, account);
  const editor = structuredClone(previous.editor);
  if (!input.editor) {
    check(editor.entries.length === roles.length, "BOT_STALE");
    for (const e of editor.entries) {
      e.name = input.names?.[e.role] ?? "";
      e.instructions = input.bots?.[e.role];
      check(
        typeof e.instructions === "string" && e.instructions.trim(),
        "BOT_CONFIG",
      );
    }
  }
  saveRoster(store, account, previous.editor, input.editor ?? editor);
  return settings(store, account);
}
function capability(agent, role, runtime, reason) {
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
          ? runtime?.[agent.runtime]?.version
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
export function describe(b, info) {
  const rt = info[b.runtime] ?? {};
  return capability(
    {
      ...b,
      name: b.name || b.role[0].toUpperCase() + b.role.slice(1) + " Bot",
      purpose: b.instructions,
      timeout: policy.timeoutMinutes,
      writes: b.role === "fix" ? "worktree" : "none",
      skills: b.skills.map((id) => ({ id, name: id })),
      mcpBindings: b.mcp.length ? [{ serverId: "workhub", tools: b.mcp }] : [],
    },
    b.role,
    rt.version,
    (!b.enabled ? "BOT_DISABLED" : problem(b)) || rt.reason,
  );
}
export function catalog(
  config,
  runtime,
  reason,
  info = { codex: { version: runtime, reason } },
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
export function frozenPlan(workflow, runtime) {
  if (workflow.executionMode === "react")
    return {
      schemaVersion: 2,
      mode: "autonomous",
      workflowId: workflow.id,
      revision: workflow.revision,
      candidates: workflow.agents
        .filter((a) => roles.includes(a.role) && a.id !== "main-agent")
        .map((a) => capability(a, a.role, runtime)),
      steps: [],
      workspace: "isolated-worktree",
      budget: {
        cycles: workflow.maxAssignments ?? policy.maxAssignments,
        repeats: 2,
        failures: 1,
      },
    };
  return historicalPlan(null, workflow, runtime);
}

// History must never borrow permissions or availability from the current Runner.
export function historicalPlan(saved, workflow = {}, runtime) {
  const agents = workflow.agents ?? [];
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
        }[type];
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
