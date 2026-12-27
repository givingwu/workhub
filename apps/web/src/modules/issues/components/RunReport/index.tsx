import { useRef } from "react";
import { Download } from "lucide-react";
import type { Run, T } from "@/models/Workspace.model";
import { exportReport } from "../../utils/export-report.util";
import CriterionEvidence from "../CriterionEvidence";

export default function RunReport({ run, t }: { run: Run; t: T }) {
  const reportRef = useRef<HTMLDivElement>(null);
  const rows = run.report;
  if (!rows?.length)
    return (
      <p>{t("此运行未记录验收报告。", "No report recorded for this run.")}</p>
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
          <div className="row flex-wrap">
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
        {rows.map((row) => (
          <CriterionEvidence key={row.id} row={row} labels={labels} t={t} />
        ))}
      </div>
    </>
  );
}
