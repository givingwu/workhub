import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cases, grade, type Scenario, type Observation } from "./cases.ts";
import { comparison } from "./repair.ts";
import { observe } from "./observe.ts";

const ids = process.argv.slice(2);
const selected = cases.filter((c) => !ids.length || ids.includes(c.id));
if (ids.some((id) => !cases.some((c) => c.id === id)))
  throw Error("Choose from " + cases.map((c) => c.id).join(", "));

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8" }).trim();
const version =
  git("rev-parse", "--short", "HEAD") +
  (git("status", "--porcelain") ? " (dirty)" : "");
const stamp = new Date().toISOString().replaceAll(":", "-");
const dir = join("outputs", "evals", stamp);
await mkdir(dir, { recursive: true });
const rows: (Scenario & {
  actual: Observation | null;
  correct: boolean;
  errors: string[];
})[] = [];
for (const scenario of selected) {
  try {
    const actual = await observe(scenario.id);
    rows.push({ ...scenario, actual, ...grade(scenario, actual) });
  } catch (error) {
    console.error(scenario.id, error);
    rows.push({
      ...scenario,
      actual: null,
      correct: false,
      errors: ["Runner error (see stderr)"],
    });
  }
}
const count = rows.filter((r) => r.correct).length;
const errors = rows.filter((r) => !r.actual).length;
const summary = [
  "# Workhub · Agent Evals v2",
  "",
  `版本 ${version} · ${process.version} · ${stamp} UTC`,
  "",
  "本地临时仓库，脚本模拟模型。评分衡量执行引擎对固定场景的处理，不能推断真实模型修复率。",
  "",
  `正确处置 ${count}/${rows.length} · 断言失败 ${rows.length - count - errors} · 运行异常 ${errors}`,
  "",
  "| 场景 | 判据 | 运行状态 | 当前结论 | 通过检查数 | 写入次数 | 评分 |",
  "|---|---|---|---|---:|---:|---|",
  ...rows.map(
    (r) =>
      `| ${r.id} | ${r.goal} | ${r.actual?.status ?? "-"} | ${r.actual?.outcome ?? "-"} | ${r.actual?.passedChecks ?? "-"} | ${r.actual?.writes ?? "-"} | ${r.correct ? "通过" : r.actual ? "失败" : "异常"} |`,
  ),
  "",
  ...comparison(rows),
  ...rows.flatMap((r) => r.errors.map((e) => `- ${r.id} · ${e}`)),
].join("\n");
await writeFile(
  join(dir, "results.jsonl"),
  rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
);
await writeFile(join(dir, "report.md"), summary + "\n");
console.log(summary, "\n", dir);
if (count !== rows.length) process.exitCode = 1;
