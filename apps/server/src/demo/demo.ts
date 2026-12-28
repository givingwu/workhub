import { frozenPlan, settings } from "@workhub/agent/bots";
import { problem } from "@workhub/agent/bots";
import { draft } from "@workhub/agent/workflow";
import { policy } from "@workhub/contracts/tools";
import { check } from "@workhub/providers";
import type { Account, Issue, PreviewOptions } from "@workhub/runner/types";
import { randomUUID } from "node:crypto";

export type DemoEvent = {
  step: string;
  summary: string;
  at: string;
  patch?: string;
  tree?: string;
  pass?: boolean;
  tests?: (string | null)[];
};
type DemoRun = ReturnType<DemoStore["preview"]> & {
  started: string;
  status: string;
  revision: number;
  step: string;
  tree: string;
  diff: string;
  events: DemoEvent[];
  seen?: boolean;
  ended?: string;
  pending?: { tree: string; patch: string; digest: string };
  freshness?: string;
  snapshot?: string;
  report?: ReturnType<typeof demoReport>;
};

import { patch } from "./demo-runner.ts";
export { Demo } from "./demo-runner.ts";
function demoReport(
  run: { criteria: string[]; tree: string; ended?: string },
  tests: (string | null)[],
) {
  return run.criteria.map((expected, index) => {
    const output = tests[index];
    const id = "AC-" + (index + 1);
    return {
      id,
      expected,
      result: output ? "pass" : "untested",
      reason: output ? "Demo · simulated result" : "Demo · no matching check",
      steps: [],
      checks: output ? ["demo"] : [],
      observations: output
        ? [
            {
              id: "demo-" + id,
              check: "demo",
              attempt: "demo",
              tree: run.tree,
              before: false,
              passed: true,
              exit: 0,
              output,
              at: run.ended,
              artifacts: [],
              current: true,
            },
          ]
        : [],
    };
  });
}

export class DemoStore {
  private readonly rows = new Map<string, unknown>();
  previews = new Map<string, ReturnType<DemoStore["preview"]>>();
  get(k: string) {
    return this.rows.get(k) ?? null;
  }
  put(k: string, v: unknown) {
    this.rows.set(k, v);
  }
  save(r: DemoRun) {
    this.put("run:" + r.id, r);
  }
  runs(): DemoRun[] {
    return [...this.rows.entries()]
      .filter(([k]) => k.startsWith("run:"))
      .map(([, r]) => r as DemoRun)
      .sort((a, b) => b.started.localeCompare(a.started));
  }
  preview(account: Account, issue: Issue, { criteria, notes }: PreviewOptions) {
    check(
      !issue.closed && Array.isArray(criteria) && criteria.length,
      "CRITERIA",
    );
    const r = {
      account,
      issue,
      criteria,
      notes,
      id: randomUUID(),
      base: "42fbc39",
      branch: "main",
      runtime: "Codex · demo",
      workflow: "Demo",
      budget: policy.maxAssignments,
      ...settings(this, account),
    };
    for (const b of Object.values(r.selected)) check(!problem(b), problem(b));
    if (r.flowRuntime === "qoder") r.runtime = "Qoder Cloud Agents · demo";
    if (r.flowRuntime === "claude-managed")
      r.runtime = "Claude Managed Agents · demo";
    if (r.flowRuntime === "claude") r.runtime = "Claude · demo";
    const plan = frozenPlan(draft(r, null).workflow, {
      codex: { version: "Codex · demo" },
      claude: { version: "Claude · demo" },
    });
    const preview = { ...r, plan };
    this.previews.set(r.id, preview);
    return preview;
  }
  start(account: Account, id: string, issue: Issue) {
    const p = this.previews.get(id);
    check(
      p &&
        p.issue.url === issue.url &&
        p.account.id === account.id &&
        p.flowRuntime === settings(this, account).flowRuntime &&
        p.editor.revision === settings(this, account).editor.revision &&
        JSON.stringify(p.versions) ===
          JSON.stringify(settings(this, account).versions),
      "STALE",
    );
    this.previews.delete(id);
    const at = new Date().toISOString();
    const summary = "从本地存储恢复币种，缺省时使用 USD。";
    const r = {
      ...p,
      started: at,
      status: "approval",
      step: "fix",
      tree: "2ec1aa4",
      diff: "",
      events: [
        { at, step: "research", summary: "初始化逻辑覆盖了已选币种。" },
        { at, step: "fix", summary, patch },
      ],
      revision: 1,
      pending: { tree: "2ec1aa4", patch, digest: randomUUID() },
    };
    this.save(r);
    return r;
  }
  action(record: { id: string }, action: string, token?: string) {
    const r = this.get("run:" + record.id) as DemoRun | undefined;
    check(r, "ACCESS");
    if (action === "seen") {
      r.seen = true;
      return;
    }
    check(
      action === "stop" ||
        (["approve", "reject"].includes(action) &&
          r.pending &&
          token === r.pending.digest),
      "STALE",
    );
    r.status =
      action === "approve"
        ? "review"
        : action === "reject"
          ? "rejected"
          : "interrupted";
    r.ended = new Date().toISOString();
    if (action === "approve") {
      check(r.pending, "STALE");
      r.diff = r.pending.patch;
      r.tree = "a35b01f";
      r.events.push({
        step: "check",
        tree: r.tree,
        summary: "demo",
        at: r.ended,
        pass: true,
        tests: r.criteria.map(
          (c: string) =>
            (
              {
                刷新后保留所选币种: "reload.html · EUR",
                金额按所选币种重新计算: "currency.xml · EUR / JPY",
              } as Record<string, string>
            )[c] ?? null,
        ),
      });
      r.freshness = "current";
      r.snapshot = r.tree;
      r.report = demoReport(r, r.events.at(-1)?.tests ?? []);
    }
    delete r.pending;
  }
}
