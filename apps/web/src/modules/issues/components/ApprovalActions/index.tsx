import { useState } from "react";
import { type T } from "@/models/Workspace.model";

export default function ApprovalActions({
  t,
  busy,
  unavailable,
  reject,
  approve,
}: {
  t: T;
  busy: boolean;
  unavailable: boolean;
  reject: (comment: string) => void;
  approve: () => void;
}) {
  const [comment, setComment] = useState("");
  return (
    <div className="row flex-wrap">
      <input
        className="grow"
        placeholder={t("拒绝原因（可选）", "Reason for declining (optional)")}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={1000}
      />
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => reject(comment)}>
          {t("拒绝", "Decline")}
        </button>
        <button
          className="primary grow"
          disabled={busy || unavailable}
          onClick={() => approve()}
        >
          {t("批准一次", "Approve once")}
        </button>
      </div>
    </div>
  );
}
