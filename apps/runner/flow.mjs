import { clean, planFor, reportFor } from "./acceptance.mjs";
import { publicationFor, preflight, deliver } from "./delivery.mjs";
import { problem } from "@workhub/bots/roster.mjs";
import { policy } from "@workhub/contracts/tools.mts";
import {
  settings,
  frozenPlan,
  historicalPlan,
  roles,
} from "@workhub/bots/capabilities.mjs";
import { history, safe, publicState } from "./history.mjs";
import { InstanceRepository } from "@workhub/git/gitlab-repository.mjs";
import { RunExecutor } from "./engine.mts";
import { Storage } from "@workhub/database/store.mts";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  builtins,
  draft,
  digest,
  configuration,
} from "@workhub/bots/workflow.mts";
import { check } from "@workhub/providers/platform.mjs";
import { openIndex } from "@workhub/database/index.mts";
export const active = (r) => ["running", "approval"].includes(r.status);
const same = (a, b) => digest(a) === digest(b);
export class FlowService {
  previews = new Map();
  locks = new Map();
  deliveries = new Map();
  constructor(root, runner) {
    this.root = root;
    this.runner = runner;
    this.db = openIndex(join(root, "workhub.sqlite"));
    this.storage = new Storage(join(root, "flowtory"));
    this.flow = new RunExecutor(this.storage);
    this.flow.repository = new InstanceRepository(
      this.storage.root,
      this.flow.processes,
    );
    for (const r of this.db.runs()) {
      if (["checking", "pushing", "creating"].includes(r.delivery?.status)) {
        this.saveDelivery(r, { status: "unknown", reason: "RESTART" });
      }
    }
    this.storage.subscribe((event) => {
      if (event.type !== "run.completed") return;
      const r = this.db.runs().find((run) => run.flowId === event.runId);
      if (r?.publishDraft) this.scheduleDelivery(r);
    });
  }
  saveDelivery(r, patch) {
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
  scheduleDelivery(r) {
    if (this.get("run:" + r.id)?.delivery || this.deliveries.has(r.id)) return;
    this.saveDelivery(r, { status: "checking" });
    const job = deliver(this, r, (patch) =>
      this.saveDelivery(r, patch),
    ).finally(() => this.deliveries.delete(r.id));
    this.deliveries.set(r.id, job);
  }
  get(k) {
    return this.db.get(k);
  }
  put(k, v) {
    this.db.put(k, v);
  }
  poolIds(issue, config) {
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
  additionalBotIds(issue, account) {
    try {
      return this.poolIds(issue, settings(this, account));
    } catch {
      return undefined;
    }
  }
  suggestions(issue) {
    try {
      return configuration(this.root, issue)?.criteria;
    } catch {
      return undefined;
    }
  }
  runs() {
    return this.db
      .runs()
      .map((r) => {
        if (!r.flowId)
          return active(r)
            ? { ...r, status: "interrupted", error: "RESTART" }
            : r;
        const state = this.storage.get(r.flowId);
        if (!state) return { ...r, status: "interrupted", error: "RESTART" };
        return this.project(r, state);
      })
      .sort((a, b) => b.started.localeCompare(a.started));
  }
  project(r, state) {
    const s = publicState(state);
    const gate = s.approvals.find((a) => a.status === "pending");
    const status = s.approvals.some((a) => a.status === "rejected")
      ? "rejected"
      : {
          completed: "review",
          awaiting_approval: "approval",
          failed: "failed",
          interrupted: "interrupted",
          cancelled: "interrupted",
          rejected: "rejected",
        }[s.status] || "running";
    const events = (s.reactCycles || []).flatMap((c) => {
      const tree = s.observationFrames?.find(
        (f) => f.cycle === c.cycle,
      )?.snapshotId;
      const attempt = s.attempts.find((a) => a.id === c.executedAttemptId);
      const result = [
        {
          step: "decide",
          summary: safe(c.overrideReason || c.reason),
          at: c.startedAt,
          tree,
        },
      ];
      if (attempt)
        result.push({
          step: c.resolvedStepId,
          summary: safe(c.directive || attempt.stepId),
          at: attempt.endedAt || attempt.startedAt,
          pass: attempt.status === "succeeded" && !c.actionFailed,
          ms: attempt.endedAt
            ? Date.parse(attempt.endedAt) - Date.parse(attempt.startedAt)
            : undefined,
          tree,
        });
      return result;
    });
    const pending = gate && {
      digest: gate.operationDigest,
      tree: gate.snapshotId,
      id: gate.id,
      step: gate.stepId,
      patch:
        gate.stepId === "verify"
          ? JSON.stringify(s.input.checks.map((c) => c.command))
          : safe(s.reactCycles?.at(-1)?.directive || gate.stepId),
    };
    return {
      ...r,
      status,
      events,
      pending,
      revision: s.revision,
      tree: s.checkSnapshot,
      ended: s.endedAt,
      step: gate?.stepId || s.attempts.at(-1)?.stepId || s.status,
      error: s.approvals.some((a) => a.status === "invalidated")
        ? "STALE"
        : s.status === "interrupted"
          ? "RESTART"
          : s.status === "cancelled"
            ? "STOP"
            : s.error
              ? "RUNNER"
              : undefined,
      approvals: s.approvals.map(
        ({ id, stepId, status, decisionAt, comment }) => ({
          comment: safe(comment),
          id,
          stepId,
          status,
          decisionAt,
        }),
      ),
    };
  }
  async detail(r) {
    if (!r.flowId) return r;
    const s = await this.flow.view(r.flowId);
    const diff = s.worktree
      ? await this.flow.repository.diff(s.id, s.worktree).catch(() => null)
      : "";
    return {
      ...this.project(r, s),
      plan: historicalPlan(r.plan, s.input.workflow, r.runtime),
      trace: history(publicState(s), this.storage.events(s.id), (artifact) =>
        this.storage.readArtifact(artifact).toString("utf8"),
      ),
      report: reportFor(r, s),
      reviewNotes: (s.review?.findings ?? []).map((f) => clean(f.summary)),
      engineStatus: s.status,
      diff: diff ?? "",
      diffUnavailable: diff === null,
      assessments: s.currentAssessments,
      outcome: s.currentOutcome,
      freshness: s.freshness,
      snapshot:
        s.input.workflow.executionMode === "react"
          ? s.acceptanceSnapshot
          : null,
    };
  }
  async dependencies(config) {
    const runtimes = {};
    for (const bot of [
      ...roles.map((role) => config.selected[role]),
      ...(config.additional ?? []),
    ]) {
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
  async preview(
    account,
    issue,
    { criteria, notes, lang, publishDraft = false },
  ) {
    check(!issue.closed, "CLOSED");
    check(
      Array.isArray(criteria) &&
        criteria.length > 0 &&
        criteria.length <= 30 &&
        criteria.every(
          (s) => typeof s === "string" && s.trim() && s.length <= 1000,
        ) &&
        typeof notes === "string" &&
        notes.length <= 5000,
      "CRITERIA",
    );
    const config = settings(this, account);
    const additionalIds = this.poolIds(issue, config);
    const used = new Set(Object.values(config.selected).map((b) => b?.id));
    const additional = additionalIds.map((id) => {
      const bot = config.editor.entries.find((b) => b.id === id);
      check(bot?.enabled && !used.has(id), "BOT_POOL");
      used.add(id);
      return bot;
    });
    const runtimes = await this.dependencies({ ...config, additional });
    const scope = await this.runner.preview(account, issue, config.flowRuntime);
    check(scope.runtime, "BOT");
    check(scope.branch && scope.base, "GIT");
    const p = {
      id: randomUUID(),
      account,
      issue,
      criteria,
      notes,
      lang: lang === "en" ? "en" : "zh",
      publishDraft,
      workflow: "FlowAgent · ReAct",
      runner: this.runner.id,
      flowRuntime: config.flowRuntime,
      bots: config.bots,
      names: config.names,
      versions: config.versions,
      selected: config.selected,
      additional,
      catalogRevision: config.editor.revision,
      runtimes,
      budget: policy.maxAssignments,
      ...scope,
    };
    for (const [key, v] of this.previews)
      if (v.expires < Date.now()) this.previews.delete(key);
    let input = draft(p, this.root);
    const cfg = configuration(this.root, issue);
    p.policyDigest = digest(cfg ?? null);
    p.scope = cfg && same(criteria, cfg.criteria) ? cfg.scope : undefined;
    p.acceptancePlan = planFor(this.root, issue, criteria, input.checks);
    if (publishDraft) {
      p.publication = publicationFor(issue, cfg, p.acceptancePlan);
      const previous = this.db
        .runs()
        .find(
          (old) =>
            same(old.account, account) &&
            old.issue.url === issue.url &&
            old.branch === p.branch &&
            old.delivery?.status === "draft" &&
            old.publication?.branch === p.publication.branch,
        );
      if (previous) {
        check((previous.targetBase ?? previous.base) === p.base, "STALE");
        p.targetBase = p.base;
        p.base = previous.delivery.commit;
        p.publication.previous = previous.delivery.url;
        p.previousRun = previous.id;
        input = draft(p, this.root);
      }
      await preflight(this, p);
    }
    const preview = await this.flow.preview(input).catch((error) => {
      if (/git operation|fetch|clone|repository/i.test(error.message))
        check(false, "GIT");
      if (/MCP/i.test(error.message)) check(false, "BOT_MCP");
      check(false, "WORKFLOW");
    });
    check(preview.baseCommit === p.base, "STALE");
    const record = {
      ...p,
      plan: frozenPlan(input.workflow, {
        ...runtimes,
        [p.flowRuntime]: { version: p.runtime },
      }),
      expires: preview.expiresAt,
      checks: input.checks,
    };
    this.previews.set(p.id, {
      ...record,
      input,
      preflightToken: preview.preflightToken,
    });
    return record;
  }
  async start(account, id, issue) {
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
    if (this.locks.has(key)) return this.locks.get(key);
    const job = this.launch(p);
    this.locks.set(key, job);
    try {
      return await job;
    } finally {
      this.locks.delete(key);
    }
  }
  matches(p) {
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
  async launch(p) {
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
    if (p.publishDraft) await preflight(this, p);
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
      flowId: result.id,
      source: sameIssue[0]?.id,
      started: new Date().toISOString(),
      diff: "",
    };
    this.put("run:" + p.id, r);
    this.previews.delete(p.id);
    this.flow.activate(result.id);
    return this.project(r, this.storage.get(result.id));
  }
  async action(r, action, token, b = {}) {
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
        ["approve", "reject"].includes(action) &&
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
    this.storage.close();
    this.db.close();
  }
}
