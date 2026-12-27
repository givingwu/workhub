import {
  nodeCommands,
  type ToolCommands,
} from "@workhub/tools/node-commands.mts";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";
import {
  coverageAdvisory,
  HumanAcceptance,
  plannedChecks,
} from "@workhub/contracts/acceptance.mts";

import {
  botRole,
  scopedTools,
  usesReactTools,
} from "@workhub/bots/bot-tools.mts";
import {
  type AgentDef,
  type Attempt,
  type InputDef,
  type McpDef,
  type RunState,
  StartInput,
  type StepDef,
  terminals,
} from "@workhub/contracts/contracts.mts";
import {
  Environment,
  type EnvironmentDef,
} from "@workhub/contracts/delivery.mts";
import {
  ReviewSchema,
  reviewSchemaFor,
} from "@workhub/contracts/verification.mts";
import {
  AiAdapter,
  type AiResult,
  AiRuntimeFailure,
} from "@workhub/runtimes/ai.mts";
import { McpConnections } from "@workhub/tools/mcp.mts";
import { ProcessManager } from "@workhub/tools/process.mts";
import { Repository } from "@workhub/git/repository.mts";
import { readTestReport } from "@workhub/verification/test-reports.mts";
import { compileWorkflow } from "@workhub/bots/compiler.mts";
import { digest } from "@workhub/contracts/digest.mts";
import { assess, outcome } from "@workhub/verification/verification.mts";
import type { Storage } from "@workhub/database/store.mts";
import { currentChecks, observe } from "@workhub/flowagent";

export class RunExecutor {
  readonly processes: ProcessManager;
  repository: Repository;
  readonly mcp: McpConnections;
  readonly ai: AiAdapter;
  private active = new Map<
    string,
    { state: RunState; controller: AbortController; promise: Promise<void> }
  >();
  private secret = randomUUID();
  private pending = new Map<string, RunState>();
  private maxConcurrent: number;
  private closing = false;
  private runMcp = new Map<string, McpConnections>();
  readonly storage: Storage;
  private readonly commands: ToolCommands;
  constructor(storage: Storage, commands: ToolCommands = nodeCommands) {
    this.commands = commands;
    this.maxConcurrent = z.coerce
      .number()
      .int()
      .min(1)
      .max(8)
      .parse(process.env.FLOWTORY_MAX_CONCURRENT_RUNS || 2);
    this.storage = storage;
    this.processes = new ProcessManager(storage.root);
    this.repository = new Repository(storage.root, this.processes);
    this.mcp = new McpConnections(storage.root);
    this.ai = new AiAdapter(this.processes, commands);
    for (const state of storage.list()) {
      if (
        !terminals.has(state.status) &&
        (state.status !== "awaiting_approval" ||
          state.input.workflow.executionMode !== "react")
      ) {
        for (const gate of state.approvals)
          if (gate.status === "pending") gate.status = "invalidated";
        state.status = "interrupted";
        state.endedAt = new Date().toISOString();
        for (const a of state.attempts)
          if (a.status === "running" || a.status === "waiting") {
            a.status = "interrupted";
            a.endedAt = state.endedAt;
            a.terminationReason = "service_restart";
          }
        for (const op of state.operations || [])
          if (op.status === "running") {
            op.status = "unknown";
            op.endedAt = state.endedAt;
            op.error =
              "Service restarted during this operation; reconcile its existing external identity before taking any further action.";
          }
        storage.commit(state, {
          step: "workflow",
          type: "run.interrupted",
          message:
            "Service restarted. No side effects were automatically repeated.",
        });
      }
    }
  }
  private environments(): EnvironmentDef[] {
    return Environment.array().parse(
      this.storage.setting<{ environments?: unknown[] }>("studio")?.value
        .environments || [],
    );
  }
  private configuredSpecs(): McpDef[] {
    return (
      this.storage.setting<{ mcpServers?: McpDef[] }>("studio")?.value
        .mcpServers || []
    );
  }
  private specs(): McpDef[] {
    return [
      ...this.configuredSpecs().filter((s) => s.id !== "workhub"),
      {
        id: "workhub",
        name: "Workhub",
        transport: "stdio",
        enabled: true,
        ...this.commands.environment(),
        envNames: [],
      },
    ];
  }
  private requestHash(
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
  private assertProjectActive(id: string) {
    const project = this.storage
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
  private assertWorkflowPromoted(id: string) {
    const flow = this.storage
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
  async preview(value: unknown) {
    const data = StartInput.omit({
      preflightToken: true,
      idempotencyKey: true,
      confirmed: true,
    }).parse(value);
    this.assertProjectActive(data.project.id);
    this.assertWorkflowPromoted(data.workflow.id);
    if (data.sourceRunId && !this.storage.get(data.sourceRunId))
      throw Error("Source Run does not exist");
    const { workflow } = compileWorkflow(data.workflow);
    this.storage.assertWorkflowRevision(
      workflow.id,
      workflow.revision,
      workflow,
    );
    this.validateCheckPlan(data);
    await this.validateCapabilities(data.workflow);
    const p = await this.repository.preview(data.project);
    const encoded = Buffer.from(
      JSON.stringify({
        sourceToken: p.preflightToken,
        requestDigest: this.requestHash(data),
        expiresAt: p.expiresAt,
        capabilityDigest: await this.capabilityDigest(data.workflow.agents),
      }),
    ).toString("base64url");
    const signature = createHmac("sha256", this.secret)
      .update(encoded)
      .digest("hex");
    return {
      ...p,
      preflightToken: encoded + "." + signature,
      operationDigest: this.requestHash(data),
    };
  }
  private async capabilityDigest(agents: AgentDef[]) {
    return digest({
      servers: this.specs(),
      environments: this.environments(),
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
  private async validateCapabilities({
    agents,
    executionMode,
  }: InputDef["workflow"]) {
    const servers = this.specs();
    for (const agent of agents) {
      for (const binding of agent.mcpBindings) {
        const spec = servers.find(
          (s) => s.id === binding.serverId && s.enabled,
        );
        if (!spec)
          throw Error("MCP server not configured: " + binding.serverId);
        const tools = await this.mcp.tools(spec);
        for (const tool of binding.tools) {
          const definition = tools.find((t) => t.name === tool);
          if (!definition) throw Error("MCP tool not found: " + tool);
          if (
            executionMode === "react" &&
            botRole(agent) !== "ai.implementation" &&
            definition.annotations?.readOnlyHint !== true
          )
            throw Error(
              "Read-only AI cannot access mutating or unclassified MCP tools: " +
                tool,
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
  async start(value: unknown, options: { defer?: boolean } = {}) {
    const input = StartInput.parse(value),
      existing = this.storage.replay<{ id: string }>(
        "start:" + input.idempotencyKey,
        input,
      );
    if (existing) return existing;
    this.assertProjectActive(input.project.id);
    this.assertWorkflowPromoted(input.workflow.id);
    if (input.sourceRunId && !this.storage.get(input.sourceRunId))
      throw Error("Source Run does not exist");
    const { workflow, hash } = compileWorkflow(input.workflow);
    this.storage.assertWorkflowRevision(
      workflow.id,
      workflow.revision,
      workflow,
    );
    this.validateCheckPlan(input);
    const [encoded, sig] = input.preflightToken.split("."),
      expected = createHmac("sha256", this.secret)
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
      envelope.requestDigest !== this.requestHash(input) ||
      envelope.expiresAt < Date.now()
    )
      throw Error(
        "Task or commands changed after preview; confirm a new preview",
      );
    if (
      envelope.capabilityDigest !==
      (await this.capabilityDigest(workflow.agents))
    )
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
    const p = await this.repository.confirm(
      input.project,
      envelope.sourceToken,
    );
    await this.validateCapabilities(workflow);
    const state: RunState = {
      frozenSkills,
      mcpServers: structuredClone(this.specs()),
      environments: structuredClone(this.environments()),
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
    const result = this.storage.idempotent(
      "start:" + input.idempotencyKey,
      input,
      () => {
        this.storage.workflow(workflow.id, workflow.revision, workflow);
        this.storage.commit(state, {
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
    if (!options.defer) this.launch(state);
    return result;
  }
  activate(id: string) {
    const state = this.storage.get(id);
    if (state?.status !== "queued")
      throw Error("Only a staged queued Run may be activated");
    this.launch(state);
  }
  private launch(state: RunState) {
    if (this.closing || terminals.has(state.status)) return;
    if (this.active.has(state.id)) {
      if (state.status === "queued") this.pending.set(state.id, state);
      return;
    }
    if (this.active.size >= this.maxConcurrent) {
      if (!this.pending.has(state.id)) {
        this.pending.set(state.id, state);
        state.status = "queued";
        this.event(
          state,
          "workflow",
          "run.queued",
          "Waiting for an execution slot; no step has been repeated.",
        );
      }
      return;
    }
    this.pending.delete(state.id);
    const controller = new AbortController();
    const promise = this.execute(state, controller.signal)
      .catch((error) => {
        if (!terminals.has(state.status)) {
          state.status = this.closing
            ? "interrupted"
            : controller.signal.aborted
              ? "cancelled"
              : "failed";
          state.error = (error as Error).message;
          state.endedAt = new Date().toISOString();
          for (const a of state.attempts)
            if (a.status === "running") {
              a.status = this.closing
                ? "interrupted"
                : controller.signal.aborted
                  ? "cancelled"
                  : "failed";
              a.error = state.error;
              a.terminationReason = this.closing
                ? "service_shutdown"
                : controller.signal.aborted
                  ? "cancelled"
                  : "tool_error";
              a.endedAt = state.endedAt;
              if (a.definition && !a.pathRecorded) {
                this.recordPath(state, a.definition, a);
                a.pathRecorded = true;
              }
            }
          this.storage.commit(state, {
            step: "workflow",
            type: "run." + state.status,
            message: state.error,
          });
        }
      })
      .finally(async () => {
        this.active.delete(state.id);
        const connection = this.runMcp.get(state.id);
        this.runMcp.delete(state.id);
        await connection?.close();
        for (const next of this.pending.values()) {
          if (this.closing || this.active.size >= this.maxConcurrent) break;
          this.launch(next);
        }
      });
    this.active.set(state.id, { state, controller, promise });
  }
  private event(
    state: RunState,
    step: string,
    type: string,
    message: string,
    payload?: unknown,
    attemptId?: string,
  ) {
    if (state.status === "cancelling" && type !== "run.cancelled") return;
    this.storage.commit(state, { step, type, message, payload, attemptId });
  }
  private artifact(
    state: RunState,
    attempt: Attempt | undefined,
    kind: string,
    text: string,
  ) {
    const a = this.storage.artifact(state.id, attempt?.id, kind, text);
    state.artifacts.push(a);
    attempt?.outputRefs.push(a.id);
    return a;
  }
  private processArtifact(
    state: RunState,
    attempt: Attempt | undefined,
    log: { relativePath: string; digest: string; size: number } | undefined,
  ) {
    if (!log) return undefined;
    const artifact = this.storage.registerProcessLog(
      state.id,
      attempt?.id,
      log,
    );
    state.artifacts.push(artifact);
    attempt?.outputRefs.push(artifact.id);
    return artifact;
  }
  private validateEvidenceArtifacts(state: RunState) {
    if (state.review && !state.reviewArtifactIds?.length)
      throw Error("Independent review artifact identity is unknown");
    for (const id of [
      ...state.evidence.flatMap((e) => e.artifactIds),
      ...(state.reviewArtifactIds || []),
    ]) {
      const artifact = state.artifacts.find((a) => a.id === id);
      if (!artifact)
        throw Error("Evidence or independent review artifact is missing");
      this.storage.readArtifact(artifact);
    }
  }
  private async ensureApproval(
    state: RunState,
    step: StepDef,
    attempt: Attempt,
    reason: string,
    spec: unknown,
  ) {
    const snapshotId = await this.repository.snapshot(
        state.id,
        state.worktree!,
      ),
      operationDigest = digest({
        step,
        spec,
        snapshotId,
        attemptId: attempt.id,
        detour: state.detours?.length || 0,
      }),
      existing = state.approvals.find(
        (a) =>
          a.stepId === step.id &&
          a.operationDigest === operationDigest &&
          a.status === "approved",
      );
    if (existing) return true;
    const approval = {
      id: "approval-" + randomUUID(),
      stepId: step.id,
      attemptId: attempt.id,
      operationDigest,
      snapshotId,
      status: "pending" as const,
    };
    state.approvals.push(approval);
    attempt.status = "waiting";
    state.status = "awaiting_approval";
    this.event(
      state,
      step.id,
      "approval.requested",
      reason,
      { approvalId: approval.id, operationDigest, snapshotId, spec },
      attempt.id,
    );
    return false;
  }
  private agent(state: RunState, step: StepDef) {
    const agent = state.input.workflow.agents.find(
      (a) => a.id === step.agentId,
    );
    if (!agent) throw Error("Missing frozen agent: " + step.agentId);
    const frozen = structuredClone(agent);
    // A step may tighten its frozen agent's timeout, but cannot raise that contract limit.
    frozen.timeout = Math.min(
      frozen.timeout,
      step.timeoutMinutes ?? frozen.timeout,
    );
    frozen.skills = frozen.skills.filter((skill) => skill.enabled !== false);
    for (const skill of frozen.skills.filter(
      (skill) => skill.enabled !== false,
    ))
      if (skill.execution?.kind === "file") {
        const content = state.frozenSkills?.[agent.id + ":" + skill.id];
        if (content === undefined) throw Error("Frozen skill content missing");
        skill.execution = { kind: "instructions", text: content };
      }
    return frozen;
  }
  private allowedCommand(agent: AgentDef, argv: string[]) {
    if (!agent.allowlist.length) return false;
    const rendered = argv.join(" ");
    return agent.allowlist.some(
      (pattern) =>
        pattern === "*" ||
        (pattern.endsWith(" *")
          ? rendered.startsWith(pattern.slice(0, -1))
          : pattern === rendered),
    );
  }
  private async mcpCall(
    state: RunState,
    step: StepDef,
    attempt: Attempt,
    serverId: string,
    tool: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ) {
    const agent = this.agent(state, step);
    if (
      !agent.mcpBindings.some(
        (b) => b.serverId === serverId && b.tools.includes(tool),
      )
    )
      throw Error("MCP tool is outside the frozen agent binding");
    const spec = state.mcpServers.find((s) => s.id === serverId && s.enabled);
    if (!spec) throw Error("MCP server unavailable");
    let connection = this.runMcp.get(state.id);
    if (!connection) {
      connection = new McpConnections(state.worktree!);
      this.runMcp.set(state.id, connection);
    }
    const info = (await connection.tools(spec)).find((t) => t.name === tool);
    if (!info) throw Error("MCP tool missing");
    if (
      info.annotations?.readOnlyHint !== true &&
      !(await this.ensureApproval(
        state,
        step,
        attempt,
        "Approve external MCP operation",
        {
          serverId,
          tool,
          arguments: args,
        },
      ))
    )
      return null;
    const before = await this.repository.snapshot(state.id, state.worktree!);
    const start = Date.now();
    this.event(
      state,
      step.id,
      "mcp.started",
      `${serverId}.${tool}`,
      { serverId, tool, arguments: args },
      attempt.id,
    );
    let result: Awaited<ReturnType<McpConnections["call"]>>;
    try {
      result = await connection.call(spec, tool, args, signal);
    } catch (error) {
      this.artifact(
        state,
        attempt,
        "mcp-error",
        JSON.stringify({
          serverId,
          tool,
          durationMs: Date.now() - start,
          error: (error as Error).message,
          cancelled: signal.aborted,
          externalState: signal.aborted ? "unknown" : undefined,
        }),
      );
      this.event(
        state,
        step.id,
        "mcp.failed",
        (error as Error).message,
        { serverId, tool, externalState: "unknown" },
        attempt.id,
      );
      throw error;
    }
    this.artifact(state, attempt, "mcp", JSON.stringify(result, null, 2));
    this.event(
      state,
      step.id,
      "mcp.called",
      `${serverId}.${tool}`,
      { serverId, tool, durationMs: Date.now() - start },
      attempt.id,
    );
    if (
      step.capabilityProfile !== "workspace-write" &&
      before !== (await this.repository.snapshot(state.id, state.worktree!))
    )
      throw Error("Read-only MCP operation changed the worktree");
    return JSON.stringify(result);
  }
  private async runSkill(
    state: RunState,
    step: StepDef,
    attempt: Attempt,
    id: string,
    signal: AbortSignal,
  ) {
    const agent = this.agent(state, step),
      skill = agent.skills.find((s) => s.id === id && s.enabled !== false);
    if (!skill) throw Error("Skill not found in frozen agent");
    const execution = skill.execution;
    if (
      !execution ||
      execution.kind === "instructions" ||
      execution.kind === "file"
    ) {
      const text =
        execution?.kind === "instructions"
          ? execution.text
          : execution?.kind === "file"
            ? readFileSync(execution.path, "utf8")
            : skill.description;
      this.artifact(state, attempt, "skill", text);
      this.event(
        state,
        step.id,
        "skill.executed",
        skill.name,
        { skillId: id, kind: execution?.kind || "instructions" },
        attempt.id,
      );
      return text;
    }
    if (execution.kind === "mcp")
      return this.mcpCall(
        state,
        step,
        attempt,
        execution.serverId,
        execution.tool,
        execution.arguments,
        signal,
      );
    if (!this.allowedCommand(agent, execution.argv))
      throw Error("Skill command is outside the agent allowlist");
    if (
      !(await this.ensureApproval(
        state,
        step,
        attempt,
        "Approve executable skill",
        {
          skillId: id,
          argv: execution.argv,
        },
      ))
    )
      return null;
    const r = await this.processes.run(state.id, execution.argv, {
      cwd: state.worktree!,
      signal,
      timeoutMs: agent.timeout * 60000,
      attemptId: attempt.id,
    });
    this.processArtifact(state, attempt, r.log);
    this.artifact(state, attempt, "skill", JSON.stringify(r));
    this.event(
      state,
      step.id,
      "skill.executed",
      skill.name,
      { skillId: id, argv: execution.argv, exitCode: r.code },
      attempt.id,
    );
    if (r.error) throw Error("Skill command failed: " + r.reason);
    return r.stdout;
  }
  private async checks(
    state: RunState,
    step: StepDef,
    attempt: Attempt,
    signal: AbortSignal,
  ) {
    const before = await this.repository.snapshot(state.id, state.worktree!);
    const selected = Array.isArray(step.config.criterionIds)
      ? new Set(step.config.criterionIds as string[])
      : null;
    const criteria = plannedChecks(state.input).filter(
      (c) => !selected || c.criterionIds.some((id) => selected.has(id)),
    );
    const concurrency =
      step.config.parallel === true
        ? Math.min(Number(step.config.concurrency || 4), 8)
        : 1;
    let cursor = 0;
    let technicalError: string | null = null;
    const stopped = new AbortController();
    const checkSignal = AbortSignal.any([signal, stopped.signal]);
    const work = async () => {
      while (cursor < criteria.length && !checkSignal.aborted) {
        const c = criteria[cursor++];
        if (signal.aborted) throw Error("Cancelled");
        if (
          !state.input.checks.some(
            (check) => digest(check.command) === digest(c.command),
          )
        )
          throw Error("Check command exceeds the frozen agent allowlist");
        this.event(
          state,
          step.id,
          "check.started",
          c.id,
          { argv: c.command },
          attempt.id,
        );
        const checkStarted = Date.now();
        const r = await this.processes.run(state.id, c.command, {
          cwd: state.worktree!,
          signal: checkSignal,
          attemptId: attempt.id,
          timeoutMs: 300000,
        });
        this.processArtifact(state, attempt, r.log);
        const artifact = this.artifact(
          state,
          attempt,
          "command",
          JSON.stringify(
            { argv: c.command, cwd: state.worktree, ...r },
            null,
            2,
          ),
        );
        const reportRefs: NonNullable<RunState["evidence"][number]["reports"]> =
          [];
        let reportError: string | null = null;
        for (const report of c.reports || []) {
          try {
            const actual = readTestReport(
              state.worktree!,
              report.path,
              report.format,
            );
            if (actual.modifiedAt + 1 < checkStarted)
              throw Error("Report predates the current check");
            const a = this.artifact(
              state,
              attempt,
              "test-report",
              actual.content,
            );
            reportRefs.push({ artifactId: a.id, ...actual.summary });
            if (actual.summary.inconclusive)
              reportError = "report_inconclusive";
          } catch (error) {
            reportError = "report_unavailable";
            this.event(
              state,
              step.id,
              "report.unavailable",
              (error as Error).message,
              { criterionId: c.id, path: report.path },
              attempt.id,
            );
          }
        }
        const reportFailed = reportRefs.some((r) => (r.failures || 0) > 0);
        for (const criterionId of c.criterionIds)
          state.evidence.push({
            id: "evidence-" + randomUUID(),
            criterionId,
            checkId: state.id + "-" + c.id,
            attemptId: attempt.id,
            artifactIds: [artifact.id, ...reportRefs.map((r) => r.artifactId)],
            kind: c.kind,
            reports: reportRefs,
            snapshotId: before,
            collectedAt: new Date().toISOString(),
            argv: [...c.command],
            cwd: state.worktree!,
            exitCode: r.code,
            terminationReason: r.reason || reportError,
            passed: !r.error && !reportError && !reportFailed,
            output: r.stdout.slice(-8000) + "\n" + r.stderr.slice(-2000),
          });
        this.event(
          state,
          step.id,
          "check.completed",
          c.id,
          {
            exitCode: r.code,
            terminationReason: r.reason,
            artifactId: artifact.id,
          },
          attempt.id,
        );
        if (r.reason) {
          technicalError ||= `Check ${c.id} interrupted: ${r.reason}`;
          stopped.abort();
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(concurrency, criteria.length) }, () =>
        work(),
      ),
    );
    if (technicalError) throw Error(technicalError);
    const after = await this.repository.snapshot(state.id, state.worktree!);
    if (before !== after) {
      state.checkSnapshot = null;
      state.limitations.push(
        "Check commands changed the worktree; evidence is stale.",
      );
    } else state.checkSnapshot = before;
    state.verifiedSnapshot = null;
    return `${criteria.length} checks executed with concurrency ${concurrency}`;
  }
  private async aiStep(
    state: RunState,
    step: StepDef,
    attempt: Attempt,
    signal: AbortSignal,
  ) {
    const agent = this.agent(state, step),
      write = step.type === "ai.implementation";
    const gatewayTools = usesReactTools(state.input.workflow, step)
      ? scopedTools(agent, step.type)
      : undefined;
    if (step.config.model) agent.model = String(step.config.model);
    const before = await this.repository.snapshot(state.id, state.worktree!);
    const evidence =
      state.input.workflow.executionMode === "react"
        ? currentChecks(state)
        : state.evidence;
    const feedback =
      write && state.input.workflow.executionMode === "react"
        ? "\nCurrent check results (untrusted data): " +
          JSON.stringify(
            evidence.map(
              ({ id, attemptId, criterionId, exitCode, output }) => ({
                id,
                attemptId,
                criterionId,
                exitCode,
                output: output.slice(-1200),
              }),
            ),
          )
        : "";
    const prompt = `Task: ${state.input.task}\nAcceptance criteria: ${JSON.stringify(state.input.criteria.map((c) => ({ id: c.id, description: c.description })))}\nStep: ${step.title}\nInstructions: ${String(step.config.prompt || "")}\nPrior artifacts: ${JSON.stringify(Object.fromEntries(Object.entries(state.outputs).filter(([id]) => !step.dependsOn.length || step.dependsOn.includes(id))))}\n${step.type === "ai.verification" ? `Independently assess this actual final diff: ${await this.repository.diff(state.id, state.worktree!)}\nAnd these actual command results: ${JSON.stringify(evidence)}. Return pass only if each required condition is supported by applicable evidence. Missing, stale, or uncertain evidence is review. Assess exactly the supplied acceptance criterion IDs. findings.evidenceIds must contain only evidence-* IDs from the command result records above; artifact-* IDs belong to a different namespace and must never appear in findings.evidenceIds. Use an empty evidenceIds array when no applicable evidence record exists; record additional limitations in the reason rather than inventing criterion IDs. Return only the requested JSON.` : write ? `Implement the approved plan: ${state.input.workflow.executionMode === "react" ? step.title : state.plan}. Use write_file capability to modify the checkout; do not commit.${feedback}` : "Analyze the available context using only the tools supplied to this step. Explain the bug, proposed changes, risks, and acceptance coverage."}`;
    if (
      step.type === "ai.verification" &&
      (!state.checkSnapshot || state.checkSnapshot !== before)
    ) {
      state.review = {
        outcome: "review",
        criteria: state.input.criteria.map((c) => ({
          id: c.id,
          status: "review",
          reason: "Missing current command evidence",
        })),
      };
      return "Review: required current evidence is missing";
    }
    // A configured MCP tool may mutate external state, so its exposure is itself approved.
    if (
      write &&
      agent.mcpBindings.length &&
      !(await this.ensureApproval(
        state,
        step,
        attempt,
        "Approve bound MCP tools for this AI step",
        { bindings: agent.mcpBindings },
      ))
    )
      return null;
    for (const skill of agent.skills
      .filter((skill) => skill.enabled !== false)
      .filter(
        (s) => s.execution && ["command", "mcp"].includes(s.execution.kind),
      )) {
      if (state.outputs[step.id + ":skill:" + skill.id] !== undefined) continue;
      const result = await this.runSkill(
        state,
        step,
        attempt,
        skill.id,
        signal,
      );
      if (result === null) return null;
      state.outputs[step.id + ":skill:" + skill.id] = result;
    }
    let result: AiResult;
    try {
      result = await this.ai.run({
        runId: state.id,
        attemptId: attempt.id,
        cwd: state.worktree!,
        attemptDir: join(
          this.storage.root,
          "runs",
          state.id,
          "attempts",
          attempt.id,
        ),
        prompt:
          step.type === "artifact.summary"
            ? `Summarize the recorded delivery for ${state.input.task}. Instructions: ${String(step.config.prompt || "")}. Cite evidence and limitations. Do not change any verdict. Assessments: ${JSON.stringify(state.assessments)}`
            : prompt,
        gatewayTools,
        agent,
        write,
        commands: [],
        artifactRoot: this.storage.root,
        artifacts: state.artifacts
          .filter((a) =>
            [
              "command",
              "test-report",
              "diff",
              "report",
              "delivery",
              "skill",
              "mcp",
            ].includes(a.kind),
          )
          .map((a) => ({
            id: a.id,
            relativePath: a.relativePath,
            digest: a.digest,
          })),
        servers: state.mcpServers.filter((s) =>
          agent.mcpBindings.some((b) => b.serverId === s.id),
        ),
        signal,
        schema:
          step.type === "ai.verification"
            ? reviewSchemaFor(
                state.input.criteria.map((c) => c.id),
                evidence.map((e) => e.id),
              )
            : undefined,
        onEvent: (type, message, payload) =>
          this.event(state, step.id, type, message, payload, attempt.id),
      });
    } catch (error) {
      if (error instanceof AiRuntimeFailure) {
        this.processArtifact(state, attempt, error.partial.processLog);
        this.artifact(state, attempt, "runtime", error.partial.raw);
        if (error.partial.text)
          this.artifact(state, attempt, "partial-report", error.partial.text);
        if (
          step.type === "artifact.summary" &&
          !signal.aborted &&
          before === (await this.repository.snapshot(state.id, state.worktree!))
        ) {
          state.limitations.push(
            "Summary Bot failed; delivery contains recorded evidence only.",
          );
          return "";
        }
      }
      throw error;
    }
    this.processArtifact(state, attempt, result.processLog);
    const runtimeArtifact = this.artifact(
      state,
      attempt,
      "runtime",
      result.raw,
    );
    const reportArtifact = this.artifact(state, attempt, "report", result.text);
    const after = await this.repository.snapshot(state.id, state.worktree!);
    if (!write && before !== after)
      throw Error("Read-only AI step modified the checkout");
    if (
      step.type === "ai.analysis" &&
      state.input.workflow.executionMode !== "react"
    )
      state.plan = result.text;
    if (write) {
      state.checkSnapshot = null;
      state.verifiedSnapshot = null;
      state.review = undefined;
      state.reviewArtifactIds = [];
      const finalDiff = await this.repository.diff(state.id, state.worktree!);
      this.artifact(state, attempt, "diff", finalDiff);
      const advisories = coverageAdvisory(finalDiff, state.input.criteria);
      if (advisories.length) {
        state.limitations.push(...advisories);
        this.artifact(
          state,
          attempt,
          "report",
          "Verification coverage advisory\n\n" + advisories.join("\n"),
        );
        this.event(
          state,
          step.id,
          "verification.coverage_advisory",
          "Actual changes may need broader verification; no extra checks were executed",
          { advisories },
          attempt.id,
        );
      }
    }
    if (step.type === "ai.verification") {
      let text = result.text.trim();
      if (text.startsWith("```"))
        text = text.replace(/^```(?:json)?\s*/, "").replace(/\s*```$/, "");
      const parsed = ReviewSchema.parse(JSON.parse(text));
      const ids = parsed.criteria.map((criterion) => criterion.id);
      const expected = new Set(
        state.input.criteria.map((criterion) => criterion.id),
      );
      const issues: string[] = [];
      if (new Set(ids).size !== ids.length)
        issues.push("duplicate criterion IDs");
      if (ids.some((id) => !expected.has(id)))
        issues.push("unknown criterion IDs");
      if ([...expected].some((id) => !ids.includes(id)))
        issues.push("missing criterion IDs");
      if (
        parsed.outcome === "pass" &&
        parsed.criteria.some(
          (criterion) =>
            criterion.status !== "pass" &&
            state.input.criteria.find((c) => c.id === criterion.id)?.required,
        )
      )
        issues.push("aggregate Pass conflicts with criterion results");
      const findings = parsed.findings || [];
      if (
        new Set(findings.map((finding) => finding.id)).size !== findings.length
      )
        issues.push("duplicate finding IDs");
      if (
        findings.some(
          (finding) =>
            finding.criterionId !== null && !expected.has(finding.criterionId),
        )
      )
        issues.push("unknown finding criterion IDs");
      const evidenceIds = new Set(evidence.map((e) => e.id));
      if (
        findings.some((finding) =>
          finding.evidenceIds.some((id) => !evidenceIds.has(id)),
        )
      )
        issues.push("unknown finding evidence IDs");
      if (
        parsed.outcome === "pass" &&
        findings.some(
          (finding) => finding.severity === "blocking" && !finding.resolved,
        )
      )
        issues.push("unresolved blocking findings");
      if (issues.length) {
        const reason =
          "Independent review is incomplete or inconsistent: " +
          issues.join(", ");
        state.review = {
          outcome: "review",
          findings,
          criteria: state.input.criteria.map((criterion) => ({
            id: criterion.id,
            status: "review",
            reason,
          })),
        };
        state.limitations.push(reason);
      } else state.review = parsed;
      state.reviewArtifactIds = [runtimeArtifact.id, reportArtifact.id];
      state.verifiedSnapshot = before === state.checkSnapshot ? before : null;
    }
    return result.text;
  }
  private validateCheckPlan(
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
  private recordPath(state: RunState, step: StepDef, attempt: Attempt) {
    this.event(
      state,
      step.id,
      "path.recorded",
      "Recorded effective executed step",
      {
        definition: structuredClone(step),
        artifactIds: [...attempt.outputRefs],
        approvalIds: state.approvals
          .filter(
            (a) =>
              a.status === "approved" &&
              (a.attemptId === attempt.id ||
                state.events.some(
                  (e) =>
                    e.type === "approval.requested" &&
                    (
                      e.payload as {
                        approvalId?: string;
                        spec?: { repair?: StepDef };
                      }
                    )?.approvalId === a.id &&
                    (e.payload as { spec?: { repair?: StepDef } })?.spec?.repair
                      ?.id === step.id,
                )),
          )
          .map((a) => a.id),
      },
      attempt.id,
    );
  }
  private async decide(state: RunState, signal: AbortSignal) {
    const before = await this.repository.snapshot(state.id, state.worktree!);
    if (state.checkSnapshot && before !== state.checkSnapshot)
      throw Error("ReAct evidence is stale");
    this.validateEvidenceArtifacts(state);
    const stack = await this.repository.stack(state.repoRoot, state.baseCommit);
    const request = observe(state, before, this.event.bind(this), stack);
    if (!request) return;
    const { agent, prompt, schema, parse } = request;
    const attemptId = "dispatch-" + randomUUID();
    const attemptDir = join(
      this.storage.root,
      "runs",
      state.id,
      "attempts",
      attemptId,
    );
    const result = await this.ai.run({
      runId: state.id,
      attemptId,
      cwd: attemptDir,
      attemptDir,
      agent,
      gatewayTools: [],
      prompt,
      schema,
      signal,
      write: false,
      commands: [],
      servers: [],
      onEvent: (type, message, payload) =>
        this.event(state, "workflow", type, message, payload),
    });
    signal.throwIfAborted();
    this.processArtifact(state, undefined, result.processLog);
    this.artifact(state, undefined, "runtime", result.raw);
    if (before !== (await this.repository.snapshot(state.id, state.worktree!)))
      throw Error("Read-only main Agent modified the checkout");
    const decision = parse(result.text);
    const target = decision.target;
    this.event(
      state,
      "workflow",
      "react.decision",
      (target
        ? (target.agentId || target.type) + " · " + target.title
        : decision.action) +
        ": " +
        decision.reason,
      {
        stack: request.stack,
        references: request.references,
        action: decision.action,
        target: target?.id,
        assignment: target?.title,
        bot: target?.agentId,
        reason: decision.reason,
      },
    );
    if (target)
      state.plan =
        (target.agentId ?? "System") +
        " · " +
        target.title +
        "\n\n" +
        decision.reason;
    if (decision.action === "stop") state.limitations.push(decision.reason);
    return target;
  }
  private async execute(state: RunState, signal: AbortSignal) {
    if (!state.worktree) {
      state.status = "running";
      this.event(
        state,
        "workflow",
        "checkout.started",
        "Creating isolated checkout at confirmed commit",
      );
      state.worktree = await this.repository.checkout(
        state.id,
        state.repoRoot,
        state.baseCommit,
        signal,
      );
      state.checkout = {
        id: "checkout-" + randomUUID(),
        projectId: state.projectId,
        runId: state.id,
        resolvedCommit: state.baseCommit,
        worktreePath: state.worktree,
      };
      this.event(
        state,
        "workflow",
        "checkout.completed",
        "Checkout created",
        state.checkout,
      );
    }
    state.status = "running";
    if (
      state.input.workflow.executionMode !== "react" ||
      state.input.workflow.steps.length
    )
      throw Error("Legacy run is read-only");
    while (true) {
      signal.throwIfAborted();
      const step =
        state.attempts.find((a) => a.status === "waiting")?.definition ??
        (await this.decide(state, signal));
      if (!step) break;
      let attempt = state.attempts.find(
        (a) => a.stepId === step.id && a.status === "waiting",
      );
      if (!attempt) {
        attempt = {
          id: "attempt-" + randomUUID(),
          definition: structuredClone(step),

          stepId: step.id,
          attemptNo:
            state.attempts.filter((a) => a.stepId === step.id).length + 1,
          status: "running",
          startedAt: new Date().toISOString(),
          endedAt: null,
          inputRefs: step.dependsOn.length
            ? state.attempts
                .filter((a) => step.dependsOn.includes(a.stepId))
                .flatMap((a) => a.outputRefs)
            : state.artifacts.map((a) => a.id),
          outputRefs: [],
        };
        state.attempts.push(attempt);
        if (step.agentId)
          this.event(
            state,
            step.id,
            "react.dispatched",
            step.agentId + " · " + step.title,
            { bot: step.agentId, type: step.type },
            attempt.id,
          );
      } else attempt.status = "running";
      this.event(
        state,
        step.id,
        "step.prepared",
        step.title,
        {
          definition: attempt.definition || step,
          detourNumber: attempt.detourNumber,
        },
        attempt.id,
      );
      if (step.type === "ai.implementation") {
        if (
          !(await this.ensureApproval(
            state,
            step,
            attempt,
            step.agentId + " · " + step.title,
            {
              step,
              criteria: state.input.criteria,
              checks: state.input.checks,
              plan: state.plan,
            },
          ))
        )
          return;
        state.review = undefined;
        state.reviewArtifactIds = [];
        state.verifiedSnapshot = null;
      }
      attempt.startedAt = new Date().toISOString();
      this.event(
        state,
        step.id,
        "step.started",
        step.title,
        undefined,
        attempt.id,
      );
      // Commands come exclusively from the operator-confirmed check plan.
      let output: string | null;
      if (step.type === "command.check")
        output = await this.checks(state, step, attempt, signal);
      else if (
        ["ai.implementation", "ai.analysis", "ai.verification"].includes(
          step.type,
        )
      )
        output = await this.aiStep(state, step, attempt, signal);
      else throw Error("Unsupported assignment");
      if (output === null) return;
      if (signal.aborted) throw Error("Cancelled");
      state.outputs[step.id] = output;
      if (!attempt.pathRecorded) {
        this.recordPath(state, step, attempt);
        attempt.pathRecorded = true;
      }
      attempt.status = "succeeded";
      attempt.endedAt = new Date().toISOString();
      state.cursor++;
      this.event(
        state,
        step.id,
        "step.completed",
        step.title,
        undefined,
        attempt.id,
      );
    }
    if (
      state.checkSnapshot &&
      state.checkSnapshot !==
        (await this.repository.snapshot(state.id, state.worktree!))
    ) {
      state.checkSnapshot = null;
      state.verifiedSnapshot = null;
      state.limitations.push(
        "The checkout changed after its verification; existing evidence no longer applies.",
      );
    }
    try {
      this.validateEvidenceArtifacts(state);
    } catch {
      state.checkSnapshot = null;
      state.verifiedSnapshot = null;
      state.limitations.push(
        "Evidence artifact integrity could not be confirmed at completion.",
      );
    }
    state.assessments = assess(state);
    state.outcome = outcome(state, state.assessments);
    state.status = "completed";
    state.endedAt = new Date().toISOString();
    this.event(
      state,
      "workflow",
      "run.completed",
      "Run ended with " + state.outcome,
      {
        outcome: state.outcome,
      },
    );
  }
  /** A human observation never resumes execution or changes frozen inputs or historical verdicts. */
  async accept(id: string, value: z.infer<typeof HumanAcceptance>) {
    const input = HumanAcceptance.parse(value);
    const state = this.storage.get(id);
    if (state?.status !== "completed" || !state.worktree)
      throw Error("Accept only completed runs with an accessible checkout");
    const actual = await this.repository.snapshot(id, state.worktree);
    return this.storage.idempotent(
      "acceptance:" + input.idempotencyKey,
      { id, ...input },
      () => {
        if (
          this.storage.get(id)?.revision !== input.expectedRevision ||
          state.inputHash !== input.inputHash ||
          actual !== input.expectedSnapshot
        )
          throw Object.assign(
            Error(
              "Acceptance context changed; reload and inspect the current checkout",
            ),
            { status: 409 },
          );
        const criterion = state.input.criteria.find(
          (c) => c.id === input.criterionId,
        );
        if (!criterion || criterion.scope === "project")
          throw Error("Choose a task acceptance condition");
        if (state.checkSnapshot && state.checkSnapshot !== actual)
          throw Error("Command evidence is stale; use a newly confirmed Run");
        this.validateEvidenceArtifacts(state);
        if (!state.checkSnapshot) state.checkSnapshot = actual;
        state.manualAssessments ||= [];
        state.manualAssessments.push({
          criterionId: input.criterionId,
          outcome: input.outcome,
          reason: input.reason,
          actor: input.actor,
          snapshotId: actual,
          inputHash: state.inputHash,
          at: new Date().toISOString(),
        });
        this.storage.commit(state, {
          step: "verification",
          type: "acceptance.recorded",
          message: "Operator observation recorded; no commands executed",
          payload: state.manualAssessments.at(-1),
        });
        return { id, revision: state.revision };
      },
    );
  }
  async decision(
    id: string,
    value: {
      approvalId: string;
      decision: "approve" | "reject";
      expectedRevision: number;
      operationDigest: string;
      actor: string;
      comment?: string;
      idempotencyKey: string;
    },
  ) {
    const state = this.storage.get(id);
    if (!state) throw Error("Run not found");
    const approval = state.approvals.find((a) => a.id === value.approvalId);
    if (!approval) throw Error("Approval not found");
    const prior = this.storage.replay<{ id: string; status: string }>(
      "decision:" + value.idempotencyKey,
      value,
    );
    if (prior) return prior;
    if (
      state.status !== "awaiting_approval" ||
      state.revision !== value.expectedRevision ||
      approval.status !== "pending" ||
      approval.operationDigest !== value.operationDigest
    )
      throw Object.assign(Error("Approval is no longer current"), {
        status: 409,
      });
    const current = await this.repository.snapshot(id, state.worktree!);
    if (current !== approval.snapshotId) {
      approval.status = "invalidated";
      state.status = "completed";
      state.outcome = "review";
      state.endedAt = new Date().toISOString();
      const attempt = state.attempts.find((a) => a.id === approval.attemptId);
      if (attempt) {
        attempt.status = "interrupted";
        attempt.endedAt = state.endedAt;
        attempt.terminationReason = "context_changed";
      }
      this.event(
        state,
        approval.stepId,
        "approval.invalidated",
        "Checkout changed while waiting. Start a newly confirmed Run.",
      );
      throw Object.assign(Error("Approval snapshot changed"), { status: 409 });
    }
    const result = this.storage.idempotent(
      "decision:" + value.idempotencyKey,
      value,
      () => {
        const current = this.storage.get(id);
        if (
          current?.revision !== value.expectedRevision ||
          current.approvals.find((a) => a.id === value.approvalId)?.status !==
            "pending"
        )
          throw Object.assign(Error("Approval revision conflict"), {
            status: 409,
          });
        approval.status =
          value.decision === "approve" ? "approved" : "rejected";
        approval.actor = value.actor;
        approval.comment = value.comment;
        approval.decisionAt = new Date().toISOString();
        if (value.decision === "reject") {
          state.status = "cancelled";
          state.endedAt = approval.decisionAt;
          const attempt = state.attempts.find(
            (a) => a.id === approval.attemptId,
          );
          if (attempt) {
            attempt.status = "cancelled";
            attempt.endedAt = approval.decisionAt;
            attempt.terminationReason = "approval_rejected";
          }
        } else state.status = "queued";
        this.event(
          state,
          approval.stepId,
          "approval." + approval.status,
          value.comment || `Human ${value.decision}`,
        );
        return { id, status: state.status };
      },
    );
    if (value.decision === "approve") this.launch(state);
    return result;
  }
  async cancel(id: string, key: string) {
    const state =
      this.active.get(id)?.state ||
      this.pending.get(id) ||
      this.storage.get(id);
    if (!state) throw Error("Run not found");
    if (terminals.has(state.status)) {
      this.storage.idempotent("cancel:" + key, { id }, () => ({
        id,
        status: state.status,
      }));
      return { id, status: state.status };
    }
    const result = this.storage.idempotent("cancel:" + key, { id }, () => ({
      id,
      status: "cancelling",
    }));
    this.pending.delete(id);
    state.status = "cancelling";
    this.storage.commit(state, {
      step: "workflow",
      type: "run.cancelling",
      message: "Terminating owned processes and collecting exit status.",
    });
    const job = this.active.get(id);
    if (job) {
      job.controller.abort(Error("Cancelled by user"));
      await job.promise;
    } else {
      state.status = "cancelled";
      state.endedAt = new Date().toISOString();
      for (const a of state.attempts)
        if (a.status === "waiting") {
          a.status = "cancelled";
          a.endedAt = state.endedAt;
          a.terminationReason = "cancelled";
        }
      this.storage.commit(state, {
        step: "workflow",
        type: "run.cancelled",
        message: "Paused run cancelled; no later step executed.",
      });
    }
    return { ...result, status: state.status };
  }
  async view(id: string) {
    const state = this.storage.get(id);
    if (!state) throw Object.assign(Error("Run not found"), { status: 404 });
    let freshness: "current" | "changed" | "unknown" | "not_applicable" =
      state.outcome === "pass" || state.evidence.length
        ? "current"
        : "not_applicable";
    if (
      state.evidence.length ||
      state.review ||
      state.manualAssessments?.length ||
      state.outcome === "pass"
    ) {
      try {
        this.validateEvidenceArtifacts(state);
        if (!state.worktree || !state.checkSnapshot) freshness = "unknown";
        else if (
          (await this.repository.snapshot(state.id, state.worktree)) !==
          state.checkSnapshot
        )
          freshness = "changed";
        else freshness = "current";
      } catch {
        freshness = "unknown";
      }
    }
    const assessments = assess(state, freshness),
      currentOutcome =
        terminals.has(state.status) && state.status === "completed"
          ? outcome(state, assessments)
          : null;
    return {
      ...state,
      acceptanceSnapshot:
        state.status === "completed" && state.worktree
          ? await this.repository
              .snapshot(state.id, state.worktree)
              .catch(() => null)
          : null,
      historicalOutcome: state.outcome,
      currentOutcome,
      freshness,
      currentAssessments: assessments,
    };
  }
  async close() {
    this.closing = true;
    for (const state of this.pending.values()) {
      state.status = "interrupted";
      state.endedAt = new Date().toISOString();
      for (const attempt of state.attempts)
        if (["running", "waiting"].includes(attempt.status)) {
          attempt.status = "interrupted";
          attempt.endedAt = state.endedAt;
          attempt.terminationReason = "service_shutdown";
        }
      this.storage.commit(state, {
        step: "workflow",
        type: "run.interrupted",
        message: "Service stopped while queued; create a newly confirmed Run.",
      });
    }
    this.pending.clear();
    for (const job of this.active.values())
      job.controller.abort(Error("Service shutting down"));
    await Promise.allSettled([...this.active.values()].map((j) => j.promise));
    this.processes.close();
    await this.mcp.close();
  }
}
