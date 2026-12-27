import { useState } from "react";
import { type T, type Run } from "@/models/Workspace.model";

export default function RunAssessment({
  item,
  t,
  canAccept,
  busy,
  record,
}: {
  item: NonNullable<Run["assessments"]>[number];
  t: T;
  canAccept: boolean;
  busy: boolean;
  record: (outcome: "pass" | "fail", reason: string) => void;
}) {
  const [reason, set] = useState("");
  return (
    <div className="pt-1 space-y-2">
      <details>
        <summary
          className={
            item.outcome === "pass"
              ? "text-good"
              : item.outcome === "fail"
                ? "text-bad"
                : "text-warn"
          }
        >
          {item.outcome === "pass"
            ? t("通过", "Pass")
            : item.outcome === "fail"
              ? t("未通过", "Failed")
              : t("未验证", "Unverified")}{" "}
          · {item.evidenceIds.length} {t("条证据", "evidence")}
        </summary>
        <p>{item.reason}</p>
        {item.evidenceIds.map((id) => (
          <p key={id} className="hint">
            {id}
          </p>
        ))}
      </details>
      {canAccept && (
        <details>
          <summary>{t("记录人工验收", "Record observation")}</summary>
          <textarea
            className="w-full my-2"
            placeholder={t(
              "填写实际操作和观察结果",
              "Describe actions and results",
            )}
            value={reason}
            onChange={(e) => set(e.target.value)}
          />
          <div className="row">
            {(["pass", "fail"] as const).map((outcome) => (
              <button
                key={outcome}
                className="btn"
                disabled={busy || !reason.trim()}
                onClick={() => record(outcome, reason)}
              >
                {outcome === "pass" ? t("通过", "Pass") : t("未通过", "Fail")}
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
