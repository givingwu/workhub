import type { RuntimeInfo } from "@workhub/agent/bots";
import { roles, settings } from "@workhub/agent/bots";
import { problem } from "@workhub/agent/bots";
import { builtins, digest } from "@workhub/agent/workflow";
import { configuration, draft } from "../verification/plan.ts";
import { openIndex } from "@workhub/database";
import { Storage } from "@workhub/database/store";
import { InstanceRepository } from "@workhub/providers/gitlab-repository";
import { check } from "@workhub/providers";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { deliver, preflight } from "../delivery/delivery.ts";
import { RunExecutor } from "./engine.mts";
import { publicState } from "../reports/history.ts";
import { createPreview } from "./preview.ts";
import { projectRun } from "../reports/run-projection.ts";
import type {
  Account,
  Configuration,
  Delivery,
  Issue,
  PendingRun,
  Preview,
  PreviewOptions,
  RunAction,
  StoredRun,
} from "../run.types.ts";
import type { LocalRunner } from "./runner.ts";
import { same } from "./same.ts";

import { flowDetail } from "../reports/run-detail.ts";
import { ensureReport, visualReport } from "../reports/run-reports.ts";
type RunSummary = StoredRun &
  Partial<
    Pick<
      ReturnType<typeof projectRun>,
      "botPath" | "assignedBot" | "pending" | "revision" | "step"
    >
  > & { status: string };

type RunnerPort = Pick<LocalRunner, "id" | "inspect" | "preview" | "platform">;
export const active = (r: { status: string }) =>
  ["running", "approval"].includes(r.status);
export class FlowService {
  readonly root: string;
  readonly runner: RunnerPort;
  readonly db;
  readonly storage;
  readonly flow;
  previews = new Map<string, PendingRun>();
  locks = new Map<string, ReturnType<FlowService["launch"]>>();
  archives = new Map<string, Promise<void>>();
  deliveries = new Map<string, Promise<void>>();
  constructor(root: string, runner: RunnerPort) {
    this.root = root;
    this.runner = runner;
    this.db = openIndex<StoredRun>(join(root, "workhub.sqlite"));
    this.storage = new Storage(join(root, "flowtory"));
    this.flow = new RunExecutor(this.storage);
    this.flow.repository = new InstanceRepository(
      this.storage.root,
      this.flow.processes,
    );
    for (const r of this.db.runs()) {
      if (
        r.delivery &&
        ["checking", "pushing", "creating"].includes(r.delivery.status)
      ) {
        this.saveDelivery(r, { status: "unknown", reason: "RESTART" });
      }
    }
    this.storage.subscribe((event) => {
      if (
        ![
          "run.completed",
          "run.failed",
          "run.cancelled",
          "approval.rejected",
          "run.interrupted",
          "acceptance.recorded",
        ].includes(event.type)
      )
        return;
      const r = this.db.runs().find((run) => run.flowId === event.runId);
      if (!r) return;
      if (r.publishDraft && event.type === "run.completed")
        this.scheduleDelivery(r);
      else if (r.autoReport)
        void this.ensureReport(r).catch(() =>
          console.warn("Report archive unavailable", r.id),
        );
    });
  }
  ensureReport(r: StoredRun) {
    return ensureReport(this, r);
  }
  async visualReport(r: StoredRun) {
    return (await this.visualReportData(r)).html;
  }
  visualReportData(r: StoredRun) {
    return visualReport(this, r);
  }
  saveDelivery(r: StoredRun, patch: Delivery) {
    check(r.publication, "DRAFT_PLAN");
    const key = "run:" + r.id;
    const latest = this.get(key);
    this.put(key, {
      ...latest,
      delivery: {
        branch: r.publication.branch,
        ...latest.delivery,
        ...patch,
        at: new Date().toISOString(),
      },
    });
  }
  scheduleDelivery(r: StoredRun) {
    if (this.get("run:" + r.id)?.delivery || this.deliveries.has(r.id)) return;
    this.saveDelivery(r, { status: "checking" });
    const job = (async () => {
      if (r.autoReport) {
        try {
          await this.ensureReport(r);
        } catch {
          this.saveDelivery(r, { status: "blocked", reason: "REPORT" });
          return;
        }
      }
      await deliver(this, r, (patch) => this.saveDelivery(r, patch));
      const delivered = this.get("run:" + r.id);
      if (r.autoReport && delivered.delivery?.status === "draft")
        await this.ensureReport(delivered).catch(() =>
          console.warn("Draft report unavailable", r.id),
        );
    })().finally(() => this.deliveries.delete(r.id));
    this.deliveries.set(r.id, job);
  }
  get(k: string) {
    return this.db.get(k);
  }
  put(k: string, v: unknown) {
    this.db.put(k, v);
  }
  poolIds(issue: Issue, config: Configuration) {
    const explicit = configuration(this.root, issue)?.additionalBotIds;
    if (explicit !== undefined) return explicit;
    const fix = config.selected.fix;
    if (!fix?.enabled || fix.runtime !== "codex") return [];
    return config.editor.entries
      .filter(
        (b) =>
          b.role === "fix" &&
          b.id !== fix.id &&
          b.id !== builtins.fix &&
          b.runtime === fix.runtime &&
          !problem(b) &&
          same(b.skills, fix.skills) &&
          same(b.mcp, fix.mcp),
      )
      .map((b) => b.id);
  }
  additionalBotIds(issue: Issue, account: Account) {
    try {
      return this.poolIds(issue, settings(this, account));
    } catch {
      return undefined;
    }
  }
  localBrowser(issue: Issue) {
    try {
      const plan = configuration(this.root, issue);
      return Boolean(plan?.browser && !plan.delivery);
    } catch {
      return false;
    }
  }
  suggestions(issue: Issue) {
    try {
      return configuration(this.root, issue)?.criteria;
    } catch {
      return undefined;
    }
  }
  runs(): RunSummary[] {
    return this.db
      .runs()
      .map((r) => {
        if (!r.flowId) {
          const legacy = r as RunSummary;
          return active(legacy)
            ? { ...r, status: "interrupted", error: "RESTART" }
            : legacy;
        }
        const state = this.storage.get(r.flowId);
        if (!state) return { ...r, status: "interrupted", error: "RESTART" };
        return projectRun(r, publicState(state));
      })
      .sort((a, b) => b.started.localeCompare(a.started));
  }
  async detail(r: StoredRun) {
    if (!r.flowId) return r;
    return this.flowDetail(r);
  }
  flowDetail(r: StoredRun) {
    return flowDetail(this, r);
  }
  async dependencies(
    config: Pick<Preview, "selected" | "additional" | "flowRuntime">,
  ) {
    const runtimes: RuntimeInfo = {};
    for (const bot of [
      ...roles.map((role) => config.selected[role]),
      ...(config.additional ?? []),
    ]) {
      check(bot, "BOT_BINDING");
      const reason = problem(bot);
      check(
        !reason,
        reason === "BOT_CONFIG" ? "BOT_" + bot.role.toUpperCase() : reason,
      );
      if (bot.runtime !== config.flowRuntime && !runtimes[bot.runtime]) {
        const info = await this.runner.inspect(bot.runtime);
        check(!info.reason, info.reason);
        runtimes[bot.runtime] = info;
      }
    }
    return runtimes;
  }
  preview(
    account: Account,
    issue: Issue,
    options: PreviewOptions & { autoPlan?: boolean },
  ) {
    return createPreview(this, account, issue, options);
  }
  async start(account: Account, id: string, issue: Issue) {
    const prior = this.runs().find(
      (r) =>
        same(r.account, account) && r.issue.url === issue.url && r.id === id,
    );
    if (prior) return prior;
    const p = this.previews.get(id);
    check(
      p &&
        p.expires > Date.now() &&
        same(account, p.account) &&
        same(issue, p.issue) &&
        this.matches(p),
      "STALE",
    );
    const key = issue.url;
    const running = this.locks.get(key);
    if (running) return running;
    const job = this.launch(p);
    this.locks.set(key, job);
    try {
      return await job;
    } finally {
      this.locks.delete(key);
    }
  }
  matches(p: PendingRun) {
    const current = settings(this, p.account);
    return (
      digest(configuration(this.root, p.issue) ?? null) === p.policyDigest &&
      current.flowRuntime === p.flowRuntime &&
      current.editor.revision === p.catalogRevision &&
      same(current.bots, p.bots) &&
      same(current.names, p.names) &&
      same(current.versions, p.versions)
    );
  }
  async launch(p: PendingRun) {
    const { input, preflightToken, ...record } = p;
    const sameIssue = this.runs().filter(
      (r) => same(r.account, p.account) && r.issue.url === p.issue.url,
    );
    check(!sameIssue.some((run) => this.deliveries.has(run.id)), "ACTIVE");
    const current = sameIssue.find(active);
    if (current) return current;
    check(same(await this.dependencies(p), p.runtimes), "STALE");
    const scope = await this.runner.preview(p.account, p.issue, p.flowRuntime);
    check(
      scope.base === (p.targetBase ?? p.base) &&
        scope.branch === p.branch &&
        scope.runtime === p.runtime &&
        same(this.get("account"), p.account) &&
        this.matches(p) &&
        same(
          this.poolIds(p.issue, settings(this, p.account)),
          p.additional.map((b) => b.id),
        ) &&
        same(draft(p, this.root), input),
      "STALE",
    );
    if (p.publishDraft) {
      check(p.publication, "DRAFT_PLAN");
      await preflight(this, { ...p, publication: p.publication });
    }
    check(same(this.get("account"), p.account) && this.matches(p), "STALE");
    const result = await this.flow.start(
      {
        ...input,
        preflightToken,
        confirmed: true,
        idempotencyKey: p.id,
      },
      { defer: true },
    );
    const r = {
      ...record,
      autoReport: true,
      flowId: result.id,
      source: sameIssue[0]?.id,
      started: new Date().toISOString(),
      diff: "",
    };
    this.put("run:" + p.id, r);
    this.previews.delete(p.id);
    this.flow.activate(result.id);
    const state = this.storage.get(result.id);
    check(state, "RUNNER");
    return projectRun(r, publicState(state));
  }
  async action(
    r: Pick<StoredRun, "id" | "flowId" | "account"> & {
      status: string;
      revision?: number;
      pending?: { digest?: string; id: string };
    },
    action: string,
    token?: string,
    b: RunAction = {},
  ) {
    if (action === "seen") {
      check(!active(r));
      const old = this.get("run:" + r.id);
      this.put("run:" + r.id, { ...old, seen: true });
      return;
    }
    check(r.flowId, "ACCESS");
    if (action !== "stop")
      check(
        this.storage.get(r.flowId)?.input.workflow.executionMode === "react",
        "STALE",
      );
    if (action === "stop") return this.flow.cancel(r.flowId, randomUUID());
    if (action === "accept") {
      const s = this.storage.get(r.flowId);
      check(
        s &&
          b.revision !== undefined &&
          b.snapshot &&
          b.criterionId &&
          (b.outcome === "pass" || b.outcome === "fail") &&
          b.reason,
        "STALE",
      );
      return this.flow.accept(s.id, {
        expectedRevision: b.revision,
        expectedSnapshot: b.snapshot,
        inputHash: s.inputHash,
        criterionId: b.criterionId,
        outcome: b.outcome,
        reason: b.reason,
        actor: r.account.login,
        idempotencyKey: randomUUID(),
      });
    }
    check(
      r.pending &&
        token === r.pending.digest &&
        token &&
        (action === "approve" || action === "reject") &&
        b.revision !== undefined &&
        b.revision === r.revision,
      "STALE",
    );
    return this.flow.decision(r.flowId, {
      decision: action,
      approvalId: r.pending.id,
      operationDigest: token,
      expectedRevision: b.revision,
      actor: r.account.login,
      comment:
        typeof b.comment === "string"
          ? b.comment.trim().slice(0, 1000)
          : undefined,
      idempotencyKey: randomUUID(),
    });
  }
  async close() {
    await this.flow.close();
    await Promise.allSettled(this.deliveries.values());
    await Promise.allSettled(this.archives.values());
    this.storage.close();
    this.db.close();
  }
}
