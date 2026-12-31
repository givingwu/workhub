import SkillEvidence from "../SkillEvidence";
import VisualReport from "../VisualReport";
import { useState, useRef } from "react";
import { CircleDashed, Download, FileSearch } from "lucide-react";
import type { Run, T } from "@/models/Workspace.model";
import { exportReport } from "../../utils/export-report.util";
import CriterionEvidence from "../CriterionEvidence";

export default function RunReport({
  retry,
  owner,
  run,
  t,
}: {
  retry?: () => void;
  owner: string;
  run: Run;
  t: T;
}) {
  const [visual, setVisual] = useState(true);
  if (!run.visualReportVersion)
    return (
      <>
        {!run.acceptancePlan && run.status === "interrupted" && (
          <section className="panel space-y-2">
            <h2>
              {t(
                "历史验收报告 · 运行已中断",
                "Historical report · Interrupted",
              )}
            </h2>
            <p>
              {t(
                "旧版运行没有归档图文报告。重启后未继续执行，原审批不可复用。",
                "This older run has no visual archive. Execution stopped after restart and previous approval cannot be reused.",
              )}
            </p>
            {!run.report?.some(
              (row) => row.observations.length || row.manual?.length,
            ) && (
              <p className="text-warn">
                {t(
                  "没有记录检查证据或截图，无法确认验收通过。",
                  "No recorded check evidence or screenshots. Acceptance is unverified.",
                )}
              </p>
            )}
            {retry && (
              <button type="button" className="btn" onClick={retry}>
                {t("重新验收预览", "Preview a new run")}
              </button>
            )}
          </section>
        )}
        <ExecutionReport run={run} t={t} />
      </>
    );
  return (
    <>
      <div className="inline-flex gap-1 bg-tone p-1 rounded-lg text-[13px] font-medium">
        {[
          t("前端验收报告", "Frontend report"),
          t("执行证据", "Execution evidence"),
        ].map((label, i) => (
          <button
            type="button"
            key={label}
            className={
              "rounded-md py-1.5 px-3 " +
              (visual === (i === 0)
                ? "bg-paper shadow-xs"
                : "text-muted hover:text-ink")
            }
            aria-pressed={visual === (i === 0)}
            onClick={() => setVisual(i === 0)}
          >
            {label}
          </button>
        ))}
      </div>
      {visual ? (
        <VisualReport owner={owner} run={run} t={t} />
      ) : (
        <ExecutionReport run={run} t={t} />
      )}
    </>
  );
}

function ExecutionReport({ run, t }: { run: Run; t: T }) {
  const reportRef = useRef<HTMLDivElement>(null);
  const rows = run.report;
  if (!rows?.length)
    return (
      <section className="grid gap-4 md:grid-cols-[2fr_3fr]">
        <div className="panel">
          <h2>{t("验收条件", "Acceptance criteria")}</h2>
          {run.criteria.map((criterion, i) => (
            <div
              className="flex gap-3 items-start rounded-xl bg-tone p-4"
              key={i}
            >
              <CircleDashed className="text-warn mt-1" />
              <div>
                {criterion}
                <p className="hint mt-1">
                  {t("尚无报告结果", "No result recorded")}
                </p>
              </div>
            </div>
          ))}
          {!run.criteria.length && (
            <p className="hint">
              {t("没有记录验收条件", "No criteria recorded")}
            </p>
          )}
        </div>
        <div className="panel">
          <h2 className="row">
            <FileSearch />
            {t("验收进度", "Verification progress")}
          </h2>
          <p>
            {t("此运行未记录验收报告。", "No report recorded for this run.")}
          </p>
          {run.pending && (
            <p className="text-warn">
              {t(
                "请先在执行记录中处理审批。",
                "Review the pending approval in run details.",
              )}
            </p>
          )}
          {run.events.slice(-3).map((event, i) => (
            <div key={i} className="row border-t pt-3">
              <b>{event.step}</b>
              {event.summary}
              <time className="hint ml-auto">
                {new Date(event.at).toLocaleTimeString()}
              </time>
            </div>
          ))}
        </div>
      </section>
    );
  const labels: Record<string, string> = {
    pass: t("通过", "Passed"),
    fail: t("失败", "Failed"),
    untested: t("未验证", "Unverified"),
    blocked: t("阻塞", "Blocked"),
  };
  const actors = run.trace?.assignments.flatMap((assignment) => {
    const bot = run.plan?.candidates.find(
      (candidate) => candidate.id === assignment.botId,
    );
    return bot && assignment.attemptIds.length
      ? [bot.name + " · v" + bot.version]
      : [];
  });
  return (
    <>
      <button
        type="button"
        className="btn"
        onClick={() =>
          reportRef.current && exportReport(reportRef.current, run.id)
        }
      >
        <Download />
        {t("下载报告", "Download report")} · HTML
      </button>
      <div ref={reportRef} className="space-y-4 [overflow-wrap:anywhere]">
        <section className="panel space-y-2">
          <h2>
            {run.issue.repo} #{run.issue.number} ·{" "}
            {t("验收报告", "Acceptance report")}
          </h2>
          <div className="row flex-wrap text-[13px] font-medium">
            {Object.entries(labels).map(([key, label]) => (
              <b
                className={
                  key === "pass"
                    ? "text-good"
                    : key === "fail"
                      ? "text-bad"
                      : "text-muted"
                }
                key={key}
              >
                {label} {rows.filter((row) => row.result === key).length}　
              </b>
            ))}
          </div>
          <p className="hint">
            Run {run.id} · {run.runtime} · {run.ended ?? run.started}
          </p>
          <p className="hint">
            Base {run.base} · {t("当前快照", "Current snapshot")}{" "}
            {run.snapshot ?? "—"}
          </p>
          {actors?.length ? <p>{actors.join(" → ")}</p> : null}
          {run.scope && <p>{run.scope}</p>}
          {run.reviewNotes?.map((note, i) => (
            <p key={i} className="text-warn">
              {t("复核提示", "Review note")} · {note}
            </p>
          ))}
          {run.delivery?.commit && (
            <p className="hint">Commit · {run.delivery.commit}</p>
          )}
          {run.delivery?.url && (
            <a
              className="text-info underline"
              href={run.delivery.url}
              target="_blank"
              rel="noreferrer"
            >
              {run.delivery.url}
            </a>
          )}
          {run.freshness !== "current" && (
            <p className="text-warn">
              {t(
                "尚未确认当前快照，历史证据仅供参考。",
                "Current snapshot unconfirmed. Prior evidence is historical.",
              )}
            </p>
          )}
        </section>
        <SkillEvidence run={run} t={t} />
        {rows.map((row) => (
          <CriterionEvidence key={row.id} row={row} labels={labels} t={t} />
        ))}
      </div>
    </>
  );
}
