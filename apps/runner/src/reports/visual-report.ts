import type { ReportInput, RunView } from "../verification/acceptance.ts";
import { mkdir, rename, writeFile, rm, lstat, open } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { clean, reportFor } from "../verification/acceptance.ts";
import { constants } from "node:fs";
import { join } from "node:path";
import { PublicError } from "@workhub/contracts/errors";

type Observations = ReturnType<typeof reportFor>[number]["observations"];
type ReadArtifact = (artifact: RunView["artifacts"][number]) => Buffer;
interface ReportRun extends ReportInput {
  id: string;
  issue: { repo: string; number: number };
  scope?: string;
  delivery?: { status: string; url?: string; commit?: string };
}

async function reportPath(root: string, id: string) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))
    throw new PublicError("ACCESS");
  const dir = join(root, "reports");
  if (!(await lstat(dir)).isDirectory()) throw new PublicError("ACCESS");
  return join(dir, id + ".html");
}

export async function reportVersion(root: string, id: string) {
  try {
    const info = await lstat(await reportPath(root, id));
    if (info.isFile()) return String(info.ctimeMs);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT")
      return "unavailable";
  }
}

export async function readVisualReport(root: string, id: string) {
  const file = await open(
    await reportPath(root, id),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = await file.stat();
    if (!info.isFile() || !info.size || info.size > 32 * 1024 * 1024)
      throw new PublicError("INVALID");
    return await file.readFile("utf8");
  } finally {
    await file.close();
  }
}

const escape = (value: unknown) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const labels = {
  pass: "通过",
  fail: "失败",
  blocked: "阻塞",
  untested: "未测",
};
export function renderReport(
  run: ReportRun,
  state: RunView,
  read: ReadArtifact,
) {
  const rows = reportFor(run, state);
  const artifacts = new Map(state.artifacts.map((a) => [a.id, a]));
  let remaining = 28 * 1024 * 1024;
  function shot(events: Observations) {
    for (const event of events) {
      const image = event.artifacts
        .map((id) => artifacts.get(id))
        .find((a) => a?.kind === "screenshot" && a.attemptId === event.attempt);
      if (!image) continue;
      try {
        const data = read(image).toString("utf8");
        if (data.length > remaining) return "截图超出归档上限";
        if (!/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(data)) return "截图格式无效";
        remaining -= data.length;
        return '<img alt="验收截图" src="data:image/png;base64,' + data + '">';
      } catch {
        return "截图不可用";
      }
    }
    return "未提供截图";
  }
  function describe(e: Observations[number]) {
    return [e.check, e.passed ? "通过" : "失败", e.at, e.output]
      .filter(Boolean)
      .join(" · ");
  }
  let fixed = 0;
  const cards = rows
    .map((row) => {
      const baseline = row.observations.filter((e) => e.before);
      const current = row.observations.filter((e) => e.current && !e.before);
      const repaired =
        row.result === "pass" &&
        baseline.some(
          (e) =>
            !e.passed && current.some((c) => c.passed && c.check === e.check),
        );
      if (repaired) fixed++;
      const tags =
        row.result !== "pass" ? "pending focus" : repaired ? "fixed focus" : "";
      const history = [
        ...row.observations.map(describe),
        ...row.manual.map((m) => [m.at, m.result, m.reason].join(" · ")),
      ];
      const block = (label: string, events: Observations, fallback: string) =>
        `<div><b>${label}</b> ${escape(events.map((e) => describe(e).split("\n")[0].slice(0, 260)).join("\n") || fallback)} · ${shot(events)}</div>`;
      return `<article class="${tags}"><h2>${escape(row.id)}　${escape(row.checks.join(", ") || "人工验收")}　<small>${labels[row.result]}</small></h2>
 ${escape(row.steps.join("\n") || row.checks.join(", ") || "未记录步骤")}
 <p>预期　${escape(row.expected)}</p><section>${block("改前", baseline, "无写入前基准")}${block("实测", current, row.reason || "无当前复测证据")}</section>
 ${history.length ? `<details><summary>检查与复测记录</summary><ol>${history.map((line) => "<li>" + escape(line) + "</li>").join("")}</ol></details>` : ""}</article>`;
    })
    .join("");
  const draft = run.delivery?.status === "draft" ? run.delivery : undefined;
  const link =
    draft && draft.url?.startsWith("https://")
      ? `<p><a href="${escape(draft.url)}" target="_blank" rel="noreferrer">Draft · ${escape(draft.commit)}</a></p>`
      : "";
  const summary = Object.entries(labels)
    .map(
      ([key, name]) => name + " " + rows.filter((r) => r.result === key).length,
    )
    .join("　");
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Workhub · 验收报告</title><style>body{font:15px/1.6 system-ui;max-width:1100px;margin:auto;padding:24px;overflow-wrap:anywhere}article{border-top:1px solid #ccc;padding-block:16px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(310px,100%),1fr));gap:16px}img{display:block;width:100%}div,li{white-space:pre-wrap}</style>
 <h1>${escape(run.issue.repo)} #${run.issue.number} · 验收报告</h1><p>Run ${escape(run.id)} · ${escape(state.status)} · ${escape(state.freshness)} · ${escape(clean(run.scope))}</p>${link}<p class="summary">${summary}　主动修复 ${fixed}</p>${cards}</html>`;
}
export function archiveRoot(
  root: string,
  state: Pick<RunView, "revision" | "freshness">,
  run?: Pick<ReportRun, "delivery">,
) {
  if (
    !Number.isSafeInteger(state.revision) ||
    !["current", "changed", "unknown", "not_applicable"].includes(
      state.freshness,
    )
  )
    throw new PublicError("INVALID");
  return join(
    root,
    "acceptance",
    "v1",
    state.revision +
      "-" +
      state.freshness +
      (run?.delivery?.status === "draft" ? "-draft" : ""),
  );
}
export async function archiveReport(
  root: string,
  run: ReportRun,
  state: RunView,
  read: ReadArtifact,
) {
  const dir = archiveRoot(root, state, run);
  const version = await reportVersion(dir, run.id);
  if (version === "unavailable") throw new PublicError("ACCESS");
  if (version) return;
  await mkdir(join(dir, "reports"), { recursive: true, mode: 0o700 });
  const dest = await reportPath(dir, run.id);
  const html = renderReport(run, state, read);
  if (Buffer.byteLength(html) > 32 * 1024 * 1024)
    throw new PublicError("INVALID");
  const temp = dest + "." + randomUUID();
  try {
    await writeFile(temp, html, { mode: 0o600, flag: "wx" });
    await rename(temp, dest);
  } finally {
    await rm(temp, { force: true });
  }
}
