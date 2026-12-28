import type { Run, T } from "@/models/Workspace.model";

type CriterionEvidenceProps = {
  row: NonNullable<Run["report"]>[number];
  labels: Record<string, string>;
  t: T;
};

export default function CriterionEvidence({
  row,
  labels,
  t,
}: CriterionEvidenceProps) {
  return (
    <article className="panel space-y-3">
      <h3 className="font-semibold">
        {row.id} · {labels[row.result]}　{row.expected}
      </h3>
      <ol className="pl-5 list-decimal">
        {row.steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
      {!row.steps.length && (
        <p className="hint">
          {t("未记录操作步骤", "No procedure recorded")} {row.checks.join(", ")}
        </p>
      )}
      {row.observations.map((observation) => (
        <details key={observation.id} className="border-t pt-2">
          <summary className="cursor-pointer">
            <span className={observation.passed ? "text-good" : "text-bad"}>
              {observation.passed ? labels.pass : labels.fail}
            </span>{" "}
            ·{" "}
            {observation.before
              ? t("修改前", "Baseline")
              : observation.current
                ? t("当前", "Current")
                : t("历史", "Prior")}{" "}
            · {observation.check} · {t("退出码", "Exit")}{" "}
            {observation.exit ?? "—"}
          </summary>
          <p className="hint">
            {observation.at} · {observation.attempt} · {observation.id}
          </p>
          <p className="hint">
            {observation.tree} · {observation.artifacts.join(", ")}
          </p>
          <pre className="whitespace-pre-wrap">
            {observation.output || t("没有输出", "No output")}
          </pre>
        </details>
      ))}
      {row.manual?.map((manual, i) => (
        <p key={i} className="hint">
          {t("人工观察", "Manual observation")} · {manual.at} ·{" "}
          {manual.current ? t("当前", "Current") : t("历史", "Prior")} ·{" "}
          {labels[manual.result] ?? manual.result} · {manual.reason}
        </p>
      ))}
      {row.reason && (
        <p>
          {row.reason === "Evidence snapshot is unknown"
            ? t("缺少可核对的验收快照。", "Evidence snapshot is unknown")
            : row.reason}
        </p>
      )}
    </article>
  );
}
