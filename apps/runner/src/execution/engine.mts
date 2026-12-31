import {
  nodeCommands,
  type ToolCommands,
} from "@workhub/runtime/node-commands";

import { z } from "zod";

import { type RunState, terminals } from "@workhub/contracts";
import type { Storage } from "@workhub/database/store";
import { Repository } from "@workhub/providers/git";
import { AiAdapter } from "@workhub/runtime";
import { McpConnections } from "@workhub/runtime/mcp";
import { ProcessManager } from "@workhub/runtime/process";
import { assess, outcome } from "@workhub/agent/verification";

import { executeRun } from "./execute.ts";
import { createRunJournal } from "./journal.ts";
import { RunMonitor } from "./monitor.ts";
import type { ExecutionPorts } from "./ports.ts";
import { createPreflight } from "./preflight.ts";
import { createReview } from "./review.ts";
export class RunExecutor {
  readonly monitor = new RunMonitor();
  readonly processes: ProcessManager;
  repository: Repository;
  readonly mcp: McpConnections;
  readonly ai: AiAdapter;
  private active = new Map<
    string,
    { state: RunState; controller: AbortController; promise: Promise<void> }
  >();
  private readonly journal;
  private pending = new Map<string, RunState>();
  private maxConcurrent: number;
  private closing = false;
  private runMcp = new Map<string, McpConnections>();
  readonly storage: Storage;
  readonly preview;
  readonly start;
  readonly accept;
  readonly decision;
  constructor(storage: Storage, commands: ToolCommands = nodeCommands) {
    this.maxConcurrent = z.coerce
      .number()
      .int()
      .min(1)
      .max(8)
      .parse(process.env.FLOWTORY_MAX_CONCURRENT_RUNS || 2);
    this.storage = storage;
    this.journal = createRunJournal(storage);
    this.processes = new ProcessManager(storage.root);
    this.repository = new Repository(storage.root, this.processes);
    this.mcp = new McpConnections(storage.root);
    this.ai = new AiAdapter(this.processes, commands);
    const repository = () => this.repository;
    const launch = (state: RunState) => this.launch(state);
    const preflight = createPreflight(
      storage,
      commands,
      this.mcp,
      repository,
      launch,
    );
    this.preview = preflight.preview;
    this.start = preflight.start;
    const review = createReview(storage, repository, this.journal, launch);
    this.accept = review.accept;
    this.decision = review.decision;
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
  private stepPorts(): ExecutionPorts {
    return {
      root: this.storage.root,
      repository: this.repository,
      processes: this.processes,
      ai: this.ai,
      runMcp: this.runMcp,
      journal: this.journal,
      monitor: this.monitor,
    };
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
        this.journal.event(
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
    const promise = executeRun(this.stepPorts(), state, controller.signal)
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
                this.journal.recordPath(state, a.definition, a);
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
        this.journal.validateEvidenceArtifacts(state);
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
