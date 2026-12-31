import EvidenceComparison from "../EvidenceComparison";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { Skeleton } from "@/components/Skeleton";
import type { Run, T } from "@/models/Workspace.model";
import { rpc } from "@/services/WorkhubApi.service";
import { parseVisualReport } from "../../utils/visual-report.util";

export default function VisualReport({
  owner,
  run,
  t,
}: {
  owner: string;
  run: Run;
  t: T;
}) {
  const [filter, setFilter] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const [zoom, setZoom] = useState({ src: "", alt: "" });
  const { repo, number } = run.issue;
  const query = useQuery({
    queryKey: ["visualReport", owner, run.id, run.visualReportVersion],
    queryFn: async ({ signal }) => {
      const data = await rpc.visualReport(
        { owner, repo, number, id: run.id },
        signal,
      );
      if (
        data.archiveVersion &&
        data.archiveVersion !== run.visualReportVersion
      )
        throw Error("Report snapshot changed");
      return {
        ...parseVisualReport(data.html),
        archived: !!data.archiveVersion,
      };
    },
    retry: false,
    staleTime: 60000,
    gcTime: 60000,
  });
  if (query.isPending) return <Skeleton />;
  if (query.isError)
    return (
      <div role="alert" className="panel">
        <p>
          {t(
            "无法读取前端验收报告。请检查连接和报告格式，文件需在 32 MiB 以内。",
            "Could not load the frontend report. Check your connection, report format and 32 MiB limit.",
          )}
        </p>
        <button
          type="button"
          className="btn"
          onClick={() => void query.refetch()}
        >
          {t("重试", "Retry")}
        </button>
      </div>
    );
  const { title, context, summary, cards } = query.data;
  function zoomImage(src: string, alt: string) {
    setZoom({ src, alt });
    dialog.current?.showModal();
  }
  const rows = new Map(run.report?.map((row) => [row.id, row]));
  const filters = [
    ["", t("全部对比", "All")],
    ["focus", t("重点", "Highlights")],
    ["review", t("待我确认", "Needs review")],
    ["pending", t("未通过", "Not passed")],
    ["fixed", t("已修复", "Fixed")],
  ];
  const visible = cards.filter((card) => !filter || card.tags.includes(filter));
  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <header className="panel space-y-2">
        <h2>{title}</h2>
        <p className="hint">{context}</p>
        <p className="font-medium">{summary}</p>
        {run.delivery?.status === "draft" &&
          run.delivery.url?.startsWith("https://") && (
            <a
              className="text-info underline"
              href={run.delivery.url}
              target="_blank"
              rel="noreferrer"
            >
              {t("查看交付草稿", "View delivered draft")} ·{" "}
              {run.delivery.commit?.slice(0, 8)}
            </a>
          )}
        <div className="row flex-wrap pt-2">
          {filters.map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={filter === key}
              className={
                "rounded-full border px-3 py-1 text-xs font-medium " +
                (filter === key
                  ? "bg-ink text-paper border-ink"
                  : "text-muted hover:bg-tone")
              }
              onClick={() => setFilter(key)}
            >
              {label} ·{" "}
              {key
                ? cards.filter((card) => card.tags.includes(key)).length
                : cards.length}
            </button>
          ))}
        </div>
      </header>
      {!visible.length && (
        <p role="status" className="panel text-muted">
          {t("没有符合条件的场景。", "No matching scenarios.")}
        </p>
      )}
      {visible.map((card) => {
        const row = query.data.archived
          ? rows.get(card.name.split(/\s/)[0])
          : undefined;
        return (
          <article key={card.name} className="panel space-y-3">
            <div className="row flex-wrap">
              <h2>{card.name}</h2>
              <strong
                className={
                  card.status === "通过"
                    ? "text-good"
                    : card.status === "失败"
                      ? "text-bad"
                      : "text-warn"
                }
              >
                {card.status}
              </strong>
              {card.url && (
                <a
                  className="text-info ml-auto"
                  href={card.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t("打开页面 ↗", "Open page ↗")}
                </a>
              )}
            </div>
            {card.review && <aside className="text-warn">{card.review}</aside>}
            <p className="whitespace-pre-wrap">{card.steps}</p>
            <p className="text-muted">{card.expected}</p>
            {row?.checks.length === 1 &&
            row.observations.filter((o) => o.before).length <= 1 &&
            row.observations.filter((o) => o.current && !o.before).length <=
              1 ? (
              <EvidenceComparison
                row={row}
                t={t}
                images={card.sections.map((s) => s.image)}
                zoom={zoomImage}
              />
            ) : (
              <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))]">
                {card.sections.map((section) => (
                  <div
                    key={section.label}
                    className="rounded-lg bg-wash p-3 flex flex-col gap-2"
                  >
                    <p className="whitespace-pre-wrap">
                      <b className="mr-2">{section.label}</b>
                      {section.description}
                    </p>
                    {section.image && (
                      <button
                        type="button"
                        className="mt-auto cursor-zoom-in"
                        onClick={() => {
                          setZoom({
                            src: section.image!,
                            alt: card.name + " · " + section.label,
                          });
                          dialog.current?.showModal();
                        }}
                      >
                        <img
                          alt={card.name + " · " + section.label}
                          className="w-full max-h-80 rounded border object-contain"
                          src={section.image}
                        />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {card.video && (
              <video
                src={card.video}
                controls
                preload="metadata"
                className="max-h-[75vh]"
              />
            )}
            {card.history.length > 0 && (
              <details>
                <summary>{card.summary}</summary>
                <ol className="list-decimal pl-5 mt-2 space-y-2">
                  {card.history.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ol>
              </details>
            )}
          </article>
        );
      })}
      <dialog
        ref={dialog}
        aria-label={zoom.alt}
        className="m-auto w-fit h-fit max-w-[96vw] max-h-[94dvh] rounded-xl backdrop:bg-black/70"
        onClose={() => setZoom({ src: "", alt: "" })}
      >
        <div className="row sticky top-0 bg-paper p-2">
          <b className="flex-1">{zoom.alt}</b>
          <button
            type="button"
            aria-label={t("关闭", "Close")}
            className="btn"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {zoom.src && (
          <button
            type="button"
            className="cursor-zoom-out block"
            onClick={() => dialog.current?.close()}
          >
            <img src={zoom.src} alt={zoom.alt} />
          </button>
        )}
      </dialog>
    </div>
  );
}
