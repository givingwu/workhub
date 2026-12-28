type RunSummary = StoredRun &
  Partial<
    Pick<ReturnType<typeof projectRun>, "pending" | "revision" | "step">
  > & { status: string };
import type { LocalRunner } from "./runner.ts";
import { projectRun } from "./run-projection.ts";
import type { RuntimeInfo } from "@workhub/bots/capabilities.ts";
import type {
  Preview,
  PendingRun,
  StoredRun,
  Issue,
  Account,
  Delivery,
  Configuration,
  PreviewOptions,
  RunAction,
} from "./run.types.ts";
import { clean, planFor, reportFor } from "./acceptance.ts";
import { publicationFor, preflight, deliver } from "./delivery.ts";
import { problem } from "@workhub/bots/roster.ts";
import { policy } from "@workhub/contracts/tools.mts";
import {
  settings,
  frozenPlan,
  historicalPlan,
  roles,
} from "@workhub/bots/capabilities.ts";
import { history, publicState } from "./history.ts";
import { InstanceRepository } from "@workhub/git/gitlab-repository.ts";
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
import { check } from "@workhub/providers/platform.ts";
import { openIndex } from "@workhub/database/index.mts";
type RunnerPort = Pick<LocalRunner, "id" | "inspect" | "preview" | "platform">;
export const active = (r: { status: string }) =>
  ["running", "approval"].includes(r.status);
const same = (a: unknown, b: unknown) => digest(a) === digest(b);
export class FlowService {
  readonly root: string;
  readonly runner: RunnerPort;
  readonly db;
  readonly storage;
  readonly flow;
  previews = new Map<string, PendingRun>();
  locks = new Map<string, ReturnType<FlowService["launch"]>>();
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
      if (event.type !== "run.completed") return;
      const r = this.db.runs().find((run) => run.flowId === event.runId);
      if (r?.publishDraft) this.scheduleDelivery(r);
    });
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
    const job = deliver(this, r, (patch) =>
      this.saveDelivery(r, patch),
    ).finally(() => this.deliveries.delete(r.id));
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
  async flowDetail(r: StoredRun) {
    const s = await this.flow.view(r.flowId);
    const timeline = publicState(s);
    const diff = s.worktree
      ? await this.flow.repository.diff(s.id, s.worktree).catch(() => null)
      : "";
    return {
      ...projectRun(r, timeline),
      plan: historicalPlan(r.plan, s.input.workflow, r.runtime),
      trace: history(timeline, this.storage.events(s.id), (artifact) =>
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
  async preview(
    account: Account,
    issue: Issue,
    { criteria, notes, lang, publishDraft = false }: PreviewOptions,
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
    const p: Preview = {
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
    const policyDigest = digest(cfg ?? null);
    p.scope = cfg && same(criteria, cfg.criteria) ? cfg.scope : undefined;
    const acceptancePlan = planFor(this.root, issue, criteria, input.checks);
    if (publishDraft) {
      p.publication = publicationFor(issue, cfg, acceptancePlan);
      const previous = this.db
        .runs()
        .find(
          (old) =>
            same(old.account, account) &&
            old.issue.url === issue.url &&
            old.branch === p.branch &&
            old.delivery?.status === "draft" &&
            old.publication?.branch === p.publication?.branch,
        );
      if (previous) {
        check((previous.targetBase ?? previous.base) === p.base, "STALE");
        p.targetBase = p.base;
        check(previous.delivery?.commit && previous.delivery.url, "STALE");
        p.base = previous.delivery.commit;
        p.publication.previous = previous.delivery.url;
        p.previousRun = previous.id;
        input = draft(p, this.root);
      }
      await preflight(this, { ...p, publication: p.publication });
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
      policyDigest,
      acceptancePlan,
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
    this.storage.close();
    this.db.close();
  }
}
