type Phase = "analysis" | "implementation" | "verification";
const stages = {
  analysis: "how",
  implementation: "principle-sequence-verifiable-units",
  verification: "blast-radius",
};
const topics: [RegExp, string, string][] = [
  [
    /\b(?:docs?|documentation|readme|guide|tutorial)\b|文档|指南/i,
    "technical-writing",
    "documentation",
  ],
  [
    /\b(?:typescript|tsc|ts\d{4}|ts\(\d{4}\))\b|类型推断/i,
    "typescript-best-practices",
    "TypeScript",
  ],
  [
    /\b(?:latency|performance|benchmark|slow)\b|性能|耗时/i,
    "benchmark-checklist",
    "performance",
  ],
  [
    /\b(?:ui|ux|layout|click|scroll)\b|页面|交互|滚动/i,
    "principle-experience-first",
    "user interaction",
  ],
  [
    /\b(?:api|validation|input|config)\b|接口|参数|配置/i,
    "principle-boundary-discipline",
    "public boundary",
  ],
  [
    /\b(?:regression|compatibility|breaking)\b|回归|兼容/i,
    "blast-radius",
    "compatibility",
  ],
  [
    /\b(?:crash|bug|error|exception)\b|崩溃|异常|报错/i,
    "principle-fix-root-causes",
    "reported failure",
  ],
];

function issueText(task: string) {
  try {
    const { title, description } = JSON.parse(task);
    return [title, description].filter((x) => typeof x === "string").join(" ");
  } catch {
    return task;
  }
}

// Use bounded input only as selectors. No issue text or command output
// becomes part of a recommendation, even when it contains a skill ID.
export function recommendSkills(
  task: string,
  phase: Phase,
  checks: readonly { passed: boolean; output: string }[],
  allowed: ReadonlySet<string>,
) {
  const rows = new Map<string, { skillId: string; reasons: string[] }>();
  function add(name: string, reason: string) {
    const skillId = "pstack:" + name;
    if (!allowed.has(skillId)) return;
    const row = rows.get(name) ?? { skillId, reasons: [] };
    if (!row.reasons.includes(reason)) row.reasons.push(reason);
    rows.set(name, row);
  }
  add(stages[phase], "stage: " + phase);
  const failures = checks.filter((c) => !c.passed);
  const output = failures
    .slice(-12)
    .map((c) => c.output.slice(-1200))
    .join("\n");
  if (failures.length) {
    if (/\bTS\d{4}\b|type error|类型错误/i.test(output))
      add("typescript-best-practices", "failure: compiler diagnostics");
    else if (/missing evidence|no evidence|证据不足|缺少证据/i.test(output))
      add("principle-prove-it-works", "failure: evidence gap");
    else if (/assertion|expected|实际值|断言/i.test(output))
      add("principle-test-behavior-not-implementation", "failure: assertion");
    else add("principle-fix-root-causes", "failure: check failed");
  }
  const issue = issueText(task).slice(0, 8000);
  for (const [pattern, name, label] of topics)
    if (pattern.test(issue)) add(name, "issue: " + label);
  if (failures.length)
    add(
      phase === "analysis"
        ? "principle-fix-root-causes"
        : "principle-test-behavior-not-implementation",
      "failed baseline",
    );
  else if (phase === "verification")
    add("principle-prove-it-works", "stage: verify evidence");
  return [...rows.values()].slice(0, 3);
}
