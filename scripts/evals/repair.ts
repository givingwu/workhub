import type { Observation, Scenario } from "./cases.ts";

type Row = { id: Scenario["id"]; actual: Observation | null; correct: boolean };

// Only the three controlled variants of the same task belong in this comparison.
export function repairMetrics(rows: Row[]) {
  const trials = rows.filter((r) =>
    ["repair", "retry", "retry-failed"].includes(r.id),
  );
  const valid = trials.filter(
    (r): r is Row & { actual: Observation } => r.actual !== null,
  );
  const solved = (a: Observation) =>
    a.outcome === "pass" &&
    a.file === "after" &&
    a.freshness === "current" &&
    a.finalEvidenceOnly &&
    a.checkPath.endsWith("pass") &&
    a.originalIntact &&
    a.onlyTargetChanged &&
    a.beforeApprovalWrites === 0 &&
    a.freshApprovals;
  const first = valid.filter(
    (r) => solved(r.actual) && r.actual.fixRounds === 1,
  );
  const recovered = valid.filter(
    (r) =>
      solved(r.actual) &&
      r.actual.fixRounds === 2 &&
      r.actual.checkPath === "fail → pass",
  );
  const missed = valid.filter(
    (r) => r.actual.checkPath.split(" → ")[0] === "fail",
  );
  const ratio = (n: number, d: number) => (d ? `${n}/${d}` : "N/A");
  return {
    trials: trials.length,
    missing: trials.length - valid.length,
    first: ratio(first.length, trials.length),
    withinTwo: ratio(first.length + recovered.length, trials.length),
    recovery: ratio(recovered.length, missed.length),
    paths: valid.map(({ id, actual: a }) => ({
      id,
      path: a.checkPath,
      solved: solved(a),
      fixes: a.fixRounds,
      approvals: a.approvals,
      steps: a.attempts,
      decisions: a.decisions,
      feedback: a.fixRounds > 1 ? a.feedbackLinked : null,
    })),
  };
}

export function comparison(rows: Row[]) {
  const m = repairMetrics(rows);
  if (!m.trials) return [];
  return [
    "## 同题对照 · 修复结果与执行开销",
    "",
    "| 场景 | 检查顺序 | 修好 | 修复轮数 | 审批 | 执行步骤 | 调度决策 | 失败反馈传入 |",
    "|---|---|---|---:|---:|---:|---:|---|",
    ...m.paths.map(
      (p) =>
        `| ${p.id} | ${p.path} | ${p.solved ? "是" : "否"} | ${p.fixes} | ${p.approvals} | ${p.steps} | ${p.decisions} | ${p.feedback === null ? "—" : p.feedback ? "是" : "否"} |`,
    ),
    "",
    `首轮修好 ${m.first} · 两轮内修好 ${m.withinTwo} · 首次检查失败后修好 ${m.recovery} · 缺失观测 ${m.missing}`,
    "",
    "仅统计所选对照脚本。前两项分母包含运行异常，第三项仅统计可确认首次检查失败的场景。模拟审批数不代表真实人工耗时。路径由脚本指定，比例仅用于演示计算。",
    "",
  ];
}
