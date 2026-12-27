import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Issue, T } from "@/models/Workspace.model";
import { Skeleton } from "@/components/Skeleton";

export default function IssueBody({
  issue,
  t,
  heading,
}: {
  issue: Issue;
  t: T;
  heading?: string;
}) {
  const [raw, setRaw] = useState(false);
  const view = useQuery({
    queryKey: ["markdown-renderer"],
    queryFn: async () => (await import("@/components/Markdown")).default,
    staleTime: Infinity,
    enabled: !!issue.body,
  });
  if (!issue.body)
    return (
      <>
        {heading && <h2>{heading}</h2>}
        <p>—</p>
      </>
    );
  const Markdown = view.data;
  return (
    <div className="space-y-3 min-w-0">
      <div className="row justify-end">
        {heading && <h2 className="mr-auto">{heading}</h2>}
        <button
          type="button"
          className="hint hover:underline"
          onClick={() => setRaw(!raw)}
        >
          {raw ? t("预览", "Preview") : t("查看源码", "View source")}
        </button>
      </div>
      {raw ? (
        <pre>{issue.body}</pre>
      ) : Markdown ? (
        <Markdown issue={issue} t={t} />
      ) : view.isFetching ? (
        <Skeleton />
      ) : (
        <div role="alert">
          {t(
            "无法加载 Markdown，已显示源码。",
            "Markdown unavailable. Showing source.",
          )}{" "}
          <button
            className="btn"
            type="button"
            onClick={() => void view.refetch()}
          >
            {t("重试", "Retry")}
          </button>
          <pre>{issue.body}</pre>
        </div>
      )}
    </div>
  );
}
