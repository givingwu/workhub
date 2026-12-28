import { policy } from "@workhub/contracts/tools.mts";
import { problem } from "@workhub/bots/roster.mjs";
import { settings, frozenPlan } from "@workhub/bots/capabilities.mjs";
import { draft } from "@workhub/bots/workflow.mts";
import { LocalRunner } from "@workhub/runner/runner.mjs";
import { check, Platform } from "@workhub/providers/platform.mjs";
const repos = ["payments-web", "coral-api", "checkout", "infra"].map(
  (n) => "sample/" + n,
);
const rows = [
  [0, 236, "避免支付重试重复扣款", "approval"],
  [3, 36, "轮换测试环境凭据", "interrupted"],
  [1, 98, "为退款请求添加幂等键", "review"],
  [2, 87, "修复购物车会话丢失", "failed"],
  [1, 104, "补充退款限额说明", "running"],
  [2, 91, "支持银行转账付款", "running"],
  [0, 248, "刷新后保留所选币种"],
  [1, 248, "统一退款金额精度"],
  [3, 42, "缓存构建依赖"],
  [0, 214, "移除重复的收据邮件", "closed"],
  [2, 76, "订单记录显示付款方式", "closed"],
  [1, 89, "校验回调签名", "closed"],
];
const patch =
  'diff --git a/currency.ts b/currency.ts\n--- a/currency.ts\n+++ b/currency.ts\n@@ -1 +1 @@\n-export const currency = "USD"\n+export const currency = localStorage.getItem("currency") ?? "USD"\n';
export class Demo extends LocalRunner {
  id = "demo";

  platform(provider, hostName) {
    const { host } = new Platform(provider, hostName);
    const account = { provider, host, login: "demo", id: "demo" };
    const issues = rows.map(([index, number, title, status]) => ({
      repo: repos[index],
      number,
      title,
      body:
        number === 248
          ? "切换币种后刷新页面，当前选择会重置为 USD。请保留用户的选择。\n\n- [ ] 刷新后保留所选币种\n- [ ] 金额按所选币种重新计算\n- [ ] 购物车商品与数量保持不变"
          : title,
      users: ["demo"],
      closed: status === "closed",
      url:
        "https://" +
        host +
        "/" +
        repos[index] +
        (provider === "GitHub" ? "/" : "/-/") +
        "issues/" +
        number,
    }));
    return {
      account: async () => account,
      projects: async () => repos,
      list: async (repo) => ({
        issues: issues.filter((i) => i.repo === repo),
        more: false,
      }),
      one: async (repo, n) => {
        const issue = issues.find((i) => i.repo === repo && i.number === n);
        check(issue, "ACCESS");
        return issue;
      },
      issues,
    };
  }
  async runtime() {
    return "Codex · demo";
  }
  async preview() {
    return { branch: "main", base: "42fbc39", runtime: await this.runtime() };
  }
  async seed(engine, a) {
    const { issues } = this.platform(a.provider);
    for (const [k, row] of rows.entries()) {
      const status = row[3];
      if (!status || status === "closed") continue;
      const r = await engine.preview(a, issues[k], {
        criteria: [row[2]],
        notes: "",
      });
      Object.assign(r, {
        started: new Date(Date.now() - k * 60000).toISOString(),
        events: [],
        tree: "2ec1aa4",
        revision: 0,
        status,
        step: k === 4 ? "review" : "check",
        diff: "",
      });
      if (status === "approval") {
        r.events.push({
          step: "fix",
          summary: "添加幂等校验",
          at: r.started,
          patch: patch
            .replaceAll("currency.ts", "payment.ts")
            .replace(/export const currency = .*/, "charge(order)")
            .replace(/export const currency = .*/, "chargeOnce(order)"),
        });
        r.pending = {
          tree: r.tree,
          patch: r.events[0].patch,
          digest: digest([r.id, 0, r.tree, r.events[0].patch]),
        };
      }
      engine.save(r);
    }
  }
}
import { randomUUID } from "node:crypto";
import { digest } from "@workhub/bots/workflow.mts";
// A fixed UI fixture, with no CLI, Git or model invocation.
// Only the two built-in demo checks have results. Custom criteria remain untested.
function demoReport(run, tests) {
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
  rows = new Map();
  previews = new Map();
  get(k) {
    return this.rows.get(k) ?? null;
  }
  put(k, v) {
    this.rows.set(k, v);
  }
  save(r) {
    this.put("run:" + r.id, r);
  }
  runs() {
    return [...this.rows.entries()]
      .filter(([k]) => k.startsWith("run:"))
      .map(([, r]) => r)
      .sort((a, b) => b.started.localeCompare(a.started));
  }
  preview(account, issue, { criteria, notes }) {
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
    if (r.flowRuntime === "claude") r.runtime = "Claude · demo";
    r.plan = frozenPlan(draft(r, null).workflow, {
      codex: { version: "Codex · demo" },
      claude: { version: "Claude · demo" },
    });
    this.previews.set(r.id, r);
    return r;
  }
  start(account, id, issue) {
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
  action(record, action, token) {
    const r = this.get("run:" + record.id);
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
      r.diff = r.pending.patch;
      r.tree = "a35b01f";
      r.events.push({
        step: "check",
        tree: r.tree,
        summary: "demo",
        at: r.ended,
        pass: true,
        tests: r.criteria.map(
          (c) =>
            ({
              刷新后保留所选币种: "reload.html · EUR",
              金额按所选币种重新计算: "currency.xml · EUR / JPY",
            })[c] ?? null,
        ),
      });
      r.freshness = "current";
      r.snapshot = r.tree;
      r.report = demoReport(r, r.events.at(-1).tests);
    }
    delete r.pending;
  }
}
