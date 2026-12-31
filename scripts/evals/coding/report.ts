import { readFile, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { bank } from "./bank.ts";
import type { usage } from "./model.ts";
import type { trial } from "./trial.ts";
type Row = Awaited<ReturnType<typeof trial>> & {
  id: string;
  arm: "direct" | "flow";
  revision: string;
  model: string;
  effort: string;
  ms: number;
  stats: ReturnType<typeof usage>;
};
export function summarize(rows: Row[]) {
  const configs = new Set(
    rows.map((r) => JSON.stringify([r.model, r.effort, r.revision])),
  );
  if (configs.size !== 1)
    throw Error(
      "Require nonempty paired runs with identical model, effort and revision",
    );
  const pairs = bank
    .filter((t) => rows.some((r) => r.id === t.id))
    .map((t) => {
      const get = (arm: string) => {
        const found = rows.filter((r) => r.id === t.id && r.arm === arm);
        if (found.length !== 1)
          throw Error("Missing or duplicate arm: " + t.id + " " + arm);
        return found[0];
      };
      return { t, a: get("direct"), b: get("flow") };
    });
  if (pairs.length * 2 !== rows.length) throw Error("Unexpected rows");
  const n = pairs.length;
  const wins = pairs.filter(({ a, b }) => !a.solved && b.solved).length;
  const losses = pairs.filter(({ a, b }) => a.solved && !b.solved).length;
  const pct = (x: number) => Number(((x * 100) / n).toFixed(1));
  const total = (arm: Row["arm"]) => {
    const set = rows.filter((r) => r.arm === arm);
    const sum = (f: (r: Row) => number) => set.reduce((s, r) => s + f(r), 0);
    const complete = set.every((r) => r.stats.calls === r.stats.measured);
    return [
      sum((r) => Number(r.scores[0]?.solved ?? false)),
      sum((r) => Number(r.solved)),
      sum((r) => Number(r.accepted && r.solved)),
      sum((r) => Number(r.accepted && !r.solved)),
      sum((r) => r.stats.calls),
      ...(complete
        ? [
            sum((r) => r.stats.input),
            sum((r) => r.stats.cached),
            sum((r) => r.stats.output),
          ]
        : ["—", "—", "—"]),
      (sum((r) => r.ms) / 1000 / n).toFixed(1),
    ].join(" | ");
  };
  const yes = (v: boolean) => (v ? "通过" : "未通过");
  return (
    [
      "# Workhub · 分层编程评测",
      "",
      `模型 ${rows[0].model} · ${rows[0].effort} · 本地 ${rows[0].revision} 加工作区变更 · ${n} 对`,
      "",
      `按最终代码通过全部公开及隐藏样例计，FlowAgent 净变化 **${pct(wins - losses)} 个百分点**。逐题对比为 ${wins} 胜、${n - wins - losses} 平、${losses} 负。`,
      "",
      "| 层级 | 任务 | 直接组 | FlowAgent | Flow 放行 | 调用次数（直接 / Flow） | 秒（直接 / Flow） |",
      "|---|---|---|---|---|---:|---:|",
      ...pairs.map(
        ({ t, a, b }) =>
          `| L${t.level} | ${t.id} | ${yes(a.solved)} | ${yes(b.solved)} | ${b.accepted ? "是" : "否"} | ${a.stats.calls} / ${b.stats.calls} | ${(a.ms / 1000).toFixed(1)} / ${(b.ms / 1000).toFixed(1)} |`,
      ),
      "",
      "| 组别 | 首稿通过 | 最终通过 | 放行且通过 | 误放 | 调用 | 输入 Token | 其中缓存 | 输出 Token | 平均秒/题 |",
      "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
      "| 直接 | " + total("direct") + " |",
      "| FlowAgent | " + total("flow") + " |",
      "",
      "直接组以公开检查作为放行条件，FlowAgent 还要经过自身验收。最终代码统一由独立评分器判定。模型每次调用使用新的 Codex CLI 会话，Token 包含 CLI 固定上下文，耗时含进程启动、检查与调度。并发和缓存会影响耗时。未换算费用。",
      "",
      "人工编写的单模块修复，每题每组各一次，最多两轮写入。隐藏用例仅在运行结束后评分。两组写入预算相同，推理调用预算未配平。结果仅描述这批样例。",
    ].join("\n") + "\n"
  );
}
if (import.meta.main) {
  const dirs = process.argv.slice(2);
  const rows: Row[] = [];
  for (const dir of dirs) {
    for (const name of await readdir(dir)) {
      if (!/-(direct|flow)\.json$/.test(name)) continue;
      const row = JSON.parse(await readFile(join(dir, name), "utf8"));
      if (row.error) throw Error("Model error: " + name);
      rows.push(row);
    }
  }
  const summary = summarize(rows);
  await writeFile(join(dirs[0], "comparison.md"), summary);
  await writeFile(
    join(dirs[0], "results.jsonl"),
    rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  console.log(summary);
}
