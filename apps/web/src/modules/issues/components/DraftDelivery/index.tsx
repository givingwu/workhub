import { ExternalLink, GitPullRequest } from "lucide-react";
import type { Run, T } from "@/models/Workspace.model";
import { message } from "@/locales/workspace";
import { Skeleton } from "@/components/Skeleton";
import { deliveryMessages } from "../../locales/delivery";
import { isDelivering } from "../../utils/delivery.util";

export default function DraftDelivery({ run, t }: { run: Run; t: T }) {
  const delivery = run.delivery;
  const state = delivery?.status ?? (run.publishDraft ? "waiting" : "local");
  const { labels, reasons } = deliveryMessages(
    t,
    Boolean(run.publication?.previous),
  );
  return (
    <section className="panel space-y-3 break-words">
      <h2 className="row">
        <GitPullRequest />
        {labels[state] ?? state}
      </h2>
      {isDelivering(run) && <Skeleton kind="line" />}
      <p>
        {run.issue.repo} ·{" "}
        {run.publication?.branch && run.publication.branch + " → "}
        {run.branch}
      </p>
      <p className="hint">Base · {run.base}</p>
      {delivery?.commit && <p className="hint">Commit · {delivery.commit}</p>}
      {run.publication && (
        <>
          <p>{run.publication.title}</p>
          <p>{run.publication.files.join(", ")}</p>
        </>
      )}
      {delivery?.reason && (
        <p role="alert" className="text-warn">
          {reasons[delivery.reason] ?? message(delivery.reason, t)}
        </p>
      )}
      {delivery?.url && (
        <a
          className="btn inline-flex"
          href={delivery.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("打开草稿", "Open draft")} <ExternalLink />
        </a>
      )}
      {state === "unknown" && (
        <a
          className="btn"
          href={run.issue.url}
          target="_blank"
          rel="noreferrer"
        >
          {t("查看远端议题", "Open issue")}
        </a>
      )}
      <p className="hint">
        {state === "local"
          ? t("本次未授权远程写入。", "Remote writes were not authorized.")
          : t(
              "仅记录本次交付结果。CI、合并及关单状态请到代码平台核对。",
              "Delivery record only. Check CI, merge and issue status on the provider.",
            )}
      </p>
    </section>
  );
}
