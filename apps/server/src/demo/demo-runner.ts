import { digest } from "@workhub/agent/workflow";
import { check, Platform } from "@workhub/providers";
import type { Account } from "@workhub/runner/types";
import { LocalRunner } from "@workhub/runner";

import type { DemoEvent, DemoStore } from "./demo.ts";
const repos = ["payments-web", "coral-api", "checkout", "infra"].map(
  (n) => "sample/" + n,
);
const rows: Array<[number, number, string, string?]> = [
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
export const patch =
  'diff --git a/currency.ts b/currency.ts\n--- a/currency.ts\n+++ b/currency.ts\n@@ -1 +1 @@\n-export const currency = "USD"\n+export const currency = localStorage.getItem("currency") ?? "USD"\n';
export class Demo extends LocalRunner {
  id = "demo";

  constructor(root = "") {
    super(root);
  }
  platform(provider: string, hostName?: string) {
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
      list: async (repo: string) => ({
        issues: issues.filter((i) => i.repo === repo),
        more: false,
      }),
      one: async (repo: string, n: number) => {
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
  async preview(
    _account: Pick<Account, "host" | "provider">,
    _issue: { repo: string },
    _kind = "codex",
  ) {
    return { branch: "main", base: "42fbc39", runtime: await this.runtime() };
  }
  async seed(engine: DemoStore, a: Account) {
    const { issues } = this.platform(a.provider);
    for (const [k, row] of rows.entries()) {
      const status = row[3];
      if (!status || status === "closed") continue;
      const preview = await engine.preview(a, issues[k], {
        criteria: [row[2]],
        notes: "",
      });
      const r = Object.assign(preview, {
        started: new Date(Date.now() - k * 60000).toISOString(),
        events: [] as DemoEvent[],
        tree: "2ec1aa4",
        revision: 0,
        status,
        step:
          status === "approval"
            ? "fix"
            : k === 4
              ? "review"
              : k === 5
                ? "fix"
                : "check",
        diff: "",
      });
      if (status === "running" || status === "review") {
        r.events.push(
          {
            step: "research",
            summary:
              k === 4
                ? "定位退款说明入口"
                : k === 5
                  ? "定位付款方式选择器"
                  : "核对重复请求路径",
            at: r.started,
          },
          {
            step: r.step,
            summary:
              k === 4
                ? "检查限额边界文案"
                : k === 5
                  ? "接入银行转账选项"
                  : "等待复核幂等断言",
            at: new Date(Date.parse(r.started) + 15000).toISOString(),
          },
        );
      }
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
        Object.assign(r, {
          pending: {
            tree: r.tree,
            patch: r.events[0].patch,
            digest: digest([r.id, 0, r.tree, r.events[0].patch]),
          },
        });
      }
      engine.save(r);
    }
  }
}

// A fixed UI fixture, with no CLI, Git or model invocation.
// Only the two built-in demo checks have results. Custom criteria remain untested.
