import { Skeleton } from "@/components/Skeleton";
import { AlertCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { message } from "@/locales/workspace";
import { type T } from "@/models/Workspace.model";

export default function IssueStatus({
  t,
  error,
  cached,
  retrying,
  retry,
  overview,
}: {
  t: T;
  error: string;
  cached: boolean;
  retrying: boolean;
  retry: () => void;
  overview: boolean;
}) {
  if (error) {
    const reason =
      error === "TimeoutError"
        ? t(
            "请求超时，请检查网络后重试。",
            "Request timed out. Check your connection and try again.",
          )
        : error === "TypeError"
          ? t(
              "无法连接工作台，请检查网络和本地服务。",
              "Cannot reach Workhub. Check your connection and local service.",
            )
          : message(error, t);
    return (
      <section
        role="alert"
        className="flex flex-wrap items-center gap-4 rounded-xl border border-warn/30 bg-warn/5 p-5"
      >
        <AlertCircle className="shrink-0 text-warn" aria-hidden="true" />
        <div className="min-w-48 flex-1 space-y-1">
          <h2>
            {cached
              ? t(
                  "刷新失败，当前显示上次加载的内容",
                  "Refresh failed. Showing previous data.",
                )
              : t("无法加载议题详情", "Could not load issue details")}
          </h2>
          <p className="text-muted">{reason}</p>
        </div>
        <button className="btn" disabled={retrying} onClick={retry}>
          {retrying ? <Skeleton kind="line" /> : t("重新加载", "Retry")}
        </button>
      </section>
    );
  }
  return cached ? null : <LoadingIssue t={t} overview={overview} />;
}

function LoadingIssue({ t, overview }: { t: T; overview: boolean }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div role="status">
      {slow && (
        <p className="mb-3 text-muted">
          {t(
            "加载时间比平时长。你可以继续等待，或返回列表稍后再试。",
            "This is taking longer than usual. You can wait or go back and try again later.",
          )}
        </p>
      )}
      <span className="sr-only">
        {t("正在加载议题详情…", "Loading issue details…")}
      </span>
      <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
        <div className="row justify-between">
          <div className="h-6 w-1/2 rounded-md bg-line" />
          <div className="h-9 w-24 rounded-lg bg-tone" />
        </div>
        <div className="h-10 w-80 max-w-full rounded-lg bg-tone" />
        <div className={overview ? "grid gap-5 lg:grid-cols-[2fr_1fr]" : ""}>
          {Array.from({ length: overview ? 2 : 1 }, (_, i) => (
            <div key={i} className="panel">
              <div className="h-4 w-1/3 rounded bg-line" />
              <div className="h-3 w-11/12 rounded bg-tone" />
              <div className="h-3 w-4/5 rounded bg-tone" />
              <div className="h-3 w-3/5 rounded bg-tone" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
