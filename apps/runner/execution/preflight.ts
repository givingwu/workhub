import { approvedServers } from "@workhub/bots/discovery.ts";
import { type ToolCommands } from "@workhub/tools/node-commands.mts";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";

import { plannedChecks } from "@workhub/contracts/acceptance.mts";

import { compileWorkflow } from "@workhub/bots/compiler.mts";
import {
  type AgentDef,
  type InputDef,
  type McpDef,
  type RunState,
  StartInput,
} from "@workhub/contracts/contracts.mts";
import {
  Environment,
  type EnvironmentDef,
} from "@workhub/contracts/delivery.mts";
import { digest } from "@workhub/contracts/digest.mts";
import type { Storage } from "@workhub/database/store.mts";
import type { Repository } from "@workhub/providers/git/repository.mts";
import type { McpConnections } from "@workhub/tools/mcp.mts";

export function createPreflight(
  storage: Pick<
    Storage,
    | "setting"
    | "get"
    | "assertWorkflowRevision"
    | "replay"
    | "idempotent"
    | "workflow"
    | "commit"
  >,
  commands: ToolCommands,
  mcp: Pick<McpConnections, "tools">,
  repository: () => Pick<Repository, "preview" | "confirm">,
  launch: (state: RunState) => void,
) {
  const secret = randomUUID();
  function environments(): EnvironmentDef[] {
    return Environment.array().parse(
      storage.setting<{ environments?: unknown[] }>("studio")?.value
        .environments || [],
    );
  }
  function configuredSpecs(): McpDef[] {
    return (
      storage.setting<{ mcpServers?: McpDef[] }>("studio")?.value.mcpServers ||
      []
    );
  }
  function specs(): McpDef[] {
    return [
      ...configuredSpecs().filter(
        (s) => s.id !== "workhub" && !/^(codex|claude)-/.test(s.id),
      ),
      ...approvedServers(),
      {
        id: "workhub",
        name: "Workhub",
        transport: "stdio",
        enabled: true,
        ...commands.environment(),
        envNames: [],
      },
    ];
  }
  function requestHash(
    input: Pick<
      InputDef,
      | "task"
      | "workflow"
      | "criteria"
      | "checks"
      | "project"
      | "sourceRunId"
      | "userId"
      | "humanMinutes"
    >,
  ) {
    return digest({
      task: input.task,
      workflow: input.workflow,
      criteria: input.criteria,
      checks: input.checks,
      project: input.project,
      sourceRunId: input.sourceRunId,
      userId: input.userId,
      humanMinutes: input.humanMinutes,
    });
  }
  /** Archiving prevents new execution while leaving existing immutable Runs readable. */
  function assertProjectActive(id: string) {
    const project = storage
      .setting<{ projects?: { id: string; archived?: boolean }[] }>("studio")
      ?.value.projects?.find((item) => item.id === id);
    if (project?.archived)
      throw Object.assign(
        Error("Restore the archived project before starting a new Run"),
        {
          status: 409,
        },
      );
  }
  function assertWorkflowPromoted(id: string) {
    const flow = storage
      .setting<{
        flows?: { id: string; lifecycle?: string; detourPolicy?: unknown }[];
      }>("studio")
      ?.value.flows?.find((flow) => flow.id === id);
    if (flow?.lifecycle === "draft")
      throw Object.assign(
        Error("Promote the workflow draft before execution"),
        { status: 409 },
      );
  }
  async function preview(value: unknown) {
    const data = StartInput.omit({
      preflightToken: true,
      idempotencyKey: true,
      confirmed: true,
    }).parse(value);
    assertProjectActive(data.project.id);
    assertWorkflowPromoted(data.workflow.id);
    if (data.sourceRunId && !storage.get(data.sourceRunId))
      throw Error("Source Run does not exist");
    const { workflow } = compileWorkflow(data.workflow);
    storage.assertWorkflowRevision(workflow.id, workflow.revision, workflow);
    validateCheckPlan(data);
    await validateCapabilities(data.workflow);
    const p = await repository().preview(data.project);
    const encoded = Buffer.from(
      JSON.stringify({
        sourceToken: p.preflightToken,
        requestDigest: requestHash(data),
        expiresAt: p.expiresAt,
        capabilityDigest: await capabilityDigest(data.workflow.agents),
      }),
    ).toString("base64url");
    const signature = createHmac("sha256", secret)
      .update(encoded)
      .digest("hex");
    return {
      ...p,
      preflightToken: encoded + "." + signature,
      operationDigest: requestHash(data),
    };
  }
  async function capabilityDigest(agents: AgentDef[]) {
    return digest({
      servers: specs(),
      environments: environments(),
      files: agents.flatMap((a) =>
        a.skills
          .filter((skill) => skill.enabled !== false)
          .filter((s) => s.execution?.kind === "file")
          .map((s) => ({
            id: s.id,
            content: readFileSync(
              (s.execution as { path: string }).path,
              "utf8",
            ),
          })),
      ),
    });
  }
  async function validateCapabilities({
    agents,
    executionMode,
  }: InputDef["workflow"]) {
    const servers = specs();
    for (const agent of agents) {
      for (const binding of agent.mcpBindings) {
        const spec = servers.find(
          (s) => s.id === binding.serverId && s.enabled,
        );
        if (!spec)
          throw Error("MCP server not configured: " + binding.serverId);
        const tools = await mcp.tools(spec);
        for (const tool of binding.tools) {
          const definition = tools.find((t) => t.name === tool);
          if (!definition) throw Error("MCP tool not found: " + tool);
          if (
            executionMode === "react" &&
            definition.annotations?.readOnlyHint !== true
          )
            throw Error(
              "AI cannot access mutating or unclassified MCP tools: " + tool,
            );
        }
      }
      for (const skill of agent.skills.filter(
        (skill) => skill.enabled !== false,
      )) {
        if (skill.execution?.kind === "file") {
          const content = readFileSync(skill.execution.path, "utf8");
          if (!content.trim()) throw Error("Skill file is empty");
        }
      }
    }
  }
  async function start(value: unknown, options: { defer?: boolean } = {}) {
    const input = StartInput.parse(value),
      existing = storage.replay<{ id: string }>(
        "start:" + input.idempotencyKey,
        input,
      );
    if (existing) return existing;
    assertProjectActive(input.project.id);
    assertWorkflowPromoted(input.workflow.id);
    if (input.sourceRunId && !storage.get(input.sourceRunId))
      throw Error("Source Run does not exist");
    const { workflow, hash } = compileWorkflow(input.workflow);
    storage.assertWorkflowRevision(workflow.id, workflow.revision, workflow);
    validateCheckPlan(input);
    const [encoded, sig] = input.preflightToken.split("."),
      expected = createHmac("sha256", secret)
        .update(encoded || "")
        .digest("hex");
    if (
      !sig ||
      sig.length !== expected.length ||
      !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    )
      throw Error(
        "Preview this exact task, workflow and commands before starting",
      );
    const envelope = JSON.parse(
      Buffer.from(encoded, "base64url").toString(),
    ) as {
      sourceToken: string;
      requestDigest: string;
      expiresAt: number;
      capabilityDigest: string;
    };
    if (
      envelope.requestDigest !== requestHash(input) ||
      envelope.expiresAt < Date.now()
    )
      throw Error(
        "Task or commands changed after preview; confirm a new preview",
      );
    if (envelope.capabilityDigest !== (await capabilityDigest(workflow.agents)))
      throw Error("MCP or Skill configuration changed after preview");
    const frozenSkills = Object.fromEntries(
      workflow.agents.flatMap((a) =>
        a.skills
          .filter((skill) => skill.enabled !== false)
          .filter((s) => s.execution?.kind === "file")
          .map((s) => [
            a.id + ":" + s.id,
            readFileSync((s.execution as { path: string }).path, "utf8"),
          ]),
      ),
    );
    const p = await repository().confirm(input.project, envelope.sourceToken);
    await validateCapabilities(workflow);
    const state: RunState = {
      frozenSkills,
      mcpServers: structuredClone(specs()),
      environments: structuredClone(environments()),
      operations: [],
      id: "run-" + randomUUID(),
      projectId: input.project.id,

      status: "queued",
      revision: 0,
      createdAt: new Date().toISOString(),
      endedAt: null,
      input: structuredClone(input),
      inputHash: digest(input),
      workflowHash: hash,
      baseCommit: p.baseCommit,
      resolvedRef: p.resolvedRef,
      dirtySource: p.dirty,
      repoRoot: p.repoRoot,
      worktree: null,
      cursor: 0,
      attempts: [],
      approvals: [],
      artifacts: [],
      evidence: [],
      assessments: [],
      events: [],
      outcome: null,
      verifiedSnapshot: null,
      checkSnapshot: null,
      plan: "",
      outputs: {},
      limitations: [
        "Code snapshots exclude ignored files and external service state.",
        "An exit code alone does not prove the business requirement.",
      ],
      sourceRunId: input.sourceRunId,
    };
    const result = storage.idempotent(
      "start:" + input.idempotencyKey,
      input,
      () => {
        storage.workflow(workflow.id, workflow.revision, workflow);
        storage.commit(state, {
          step: "workflow",
          type: "run.created",
          message:
            "Frozen project, commit, workflow, agents and acceptance commands.",
          payload: { baseCommit: state.baseCommit, workflowHash: hash },
        });
        return { id: state.id };
      },
    );
    if (result.id !== state.id) return result;
    if (!options.defer) launch(state);
    return result;
  }
  function validateCheckPlan(
    input: Pick<InputDef, "criteria" | "checks" | "workflow">,
  ) {
    const checks = plannedChecks(input);
    if (new Set(checks.map((c) => c.id)).size !== checks.length)
      throw Error("Check IDs must be unique");
    const ids = new Set(input.criteria.map((c) => c.id));
    for (const check of checks) {
      if (
        new Set(check.criterionIds).size !== check.criterionIds.length ||
        check.criterionIds.some((id) => !ids.has(id))
      )
        throw Error(
          "Check coverage must reference unique, known criterion IDs",
        );
    }
  }
  return { preview, start };
}
