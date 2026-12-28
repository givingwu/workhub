import {
  ExternalLink,
  GitPullRequest,
  GitBranch,
  GitCommitHorizontal,
  Files,
  ArrowRight,
  FileCode2,
} from "lucide-react";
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
  const publication = run.publication;
  const tone =
    state === "draft"
      ? "bg-good/10 text-good"
      : delivery?.reason
        ? "bg-warn/10 text-warn"
        : "bg-tone text-muted";
  return (
    <section className="rounded-xl border bg-paper shadow-xs [overflow-wrap:anywhere]">
      <header className="flex items-center gap-4 flex-wrap p-5">
        <div className="flex-1 basis-64 min-w-0 space-y-2">
          <div className="row flex-wrap text-xs text-muted">
            <h2
              className={
                "row gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium " +
                tone
              }
            >
              <GitPullRequest className="size-3.5" />
              {labels[state] ?? state}
            </h2>
            {run.issue.repo}
          </div>
          {publication && (
            <p className="font-semibold text-lg tracking-tight">
              {publication.title}
            </p>
          )}
        </div>
        {delivery?.url && (
          <a
            className="primary"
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
            <ExternalLink />
          </a>
        )}
      </header>
      {isDelivering(run) && (
        <div className="px-5 pb-4">
          <Skeleton kind="line" />
        </div>
      )}
      {delivery?.reason && (
        <p
          role="alert"
          className="mx-5 mb-4 text-warn bg-warn/10 p-3 rounded-md"
        >
          {reasons[delivery.reason] ?? message(delivery.reason, t)}
        </p>
      )}
      <dl className="divide-y mx-5 border-y text-[13px]">
        <div className="grid sm:grid-cols-[9rem_1fr] gap-2 py-4">
          <dt className="row text-muted">
            <GitBranch />
            {t("交付分支", "Branches")}
          </dt>
          <dd className="row flex-wrap">
            {publication && (
              <>
                <code className="rounded-md bg-info/10 text-info px-2 py-1">
                  {publication.branch}
                </code>
                <ArrowRight className="text-muted" />
              </>
            )}
            <code className="rounded-md bg-tone px-2 py-1">{run.branch}</code>
          </dd>
        </div>
        <div className="grid sm:grid-cols-[9rem_1fr] gap-2 py-4">
          <dt className="row text-muted self-start">
            <GitCommitHorizontal />
            {t("提交记录", "Commits")}
          </dt>
          <dd className="min-w-0">
            <details>
              <summary className="text-muted text-xs">
                Base <code className="text-ink">{run.base.slice(0, 8)}</code>
                {delivery?.commit && (
                  <>
                    　→　Commit{" "}
                    <code className="text-ink">
                      {delivery.commit.slice(0, 8)}
                    </code>
                  </>
                )}
              </summary>
              <div className="mt-2 bg-wash rounded-md p-3 font-mono text-xs space-y-1 select-all">
                <p>Base　{run.base}</p>
                {delivery?.commit && <p>Commit　{delivery.commit}</p>}
              </div>
            </details>
          </dd>
        </div>
        {publication && (
          <div className="grid sm:grid-cols-[9rem_1fr] gap-2 py-4">
            <dt className="row text-muted self-start">
              <Files />
              {t("授权文件", "Allowed files")}{" "}
              <span className="rounded-full bg-tone px-2 text-xs">
                {publication.files.length}
              </span>
            </dt>
            <dd className="space-y-2">
              {publication.files.map((file) => (
                <div className="row" key={file}>
                  <FileCode2 className="text-muted" />
                  <code className="min-w-0">{file}</code>
                </div>
              ))}
            </dd>
          </div>
        )}
      </dl>
      <footer className="hint px-5 py-4">
        {state === "local"
          ? t("本次未授权远程写入。", "Remote writes were not authorized.")
          : t(
              "仅记录本次交付结果。CI、合并及关单状态请到代码平台核对。",
              "Delivery record only. Check CI, merge and issue status on the provider.",
            )}
      </footer>
    </section>
  );
}
