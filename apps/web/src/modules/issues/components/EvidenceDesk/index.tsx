import { useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  ChevronRight,
  Maximize2,
  CircleX,
} from "lucide-react";
import type { Run, T } from "@/models/Workspace.model";
import { useVisualReport } from "../../hooks/visual-report.hook";

type Props = { owner: string; run: Run; t: T; onOpen: () => void };
export default function EvidenceDesk({ owner, run, t, onOpen }: Props) {
  const [index, select] = useState(0);
  const visual = useVisualReport(owner, run);
  const rows = run.report ?? [];
  const items = rows.length ? rows.map((row) => row.expected) : run.criteria;
  const passed = rows.filter((row) => row.result === "pass").length;
  const selected = items[index] ? index : 0;
  const row = rows[selected];
  const card = visual.data?.cards.find(
    (item) =>
      (visual.data?.archived && row && item.name.split(/\s/)[0] === row.id) ||
      (!visual.data?.archived && item.name === items[selected]),
  );
  const image = card?.sections.at(-1)?.image;
  const observation = row?.observations.findLast(
    (entry) => entry.current && !entry.before,
  );
  const delivered = run.delivery?.status === "draft";
  return (
    <div className="evidence-desk">
      <section>
        <h2>{t("验收条件", "Acceptance criteria")}</h2>
        <p className="text-muted mt-2">
          {passed} / {items.length} {t("通过", "checks passed")}
        </p>
        <progress
          aria-label={t("验收进度", "Checks passed")}
          value={passed}
          max={items.length || 1}
        />
        {items.map((item, i) => {
          const result = rows[i]?.result;
          const Icon =
            result === "pass"
              ? CircleCheck
              : result === "fail"
                ? CircleX
                : CircleDashed;
          return (
            <button
              key={i}
              aria-pressed={selected === i}
              onClick={() => select(i)}
            >
              <Icon
                className={
                  result === "pass"
                    ? "text-good"
                    : result === "fail"
                      ? "text-bad"
                      : "text-warn"
                }
              />
              <span>
                {item}
                <small>
                  {rows[i]?.checks.join(" · ") ||
                    rows[i]?.reason ||
                    result ||
                    t("尚无报告结果", "No result recorded")}
                </small>
              </span>
              <ChevronRight />
            </button>
          );
        })}
        {!items.length && (
          <p>{t("没有记录验收条件", "No criteria recorded")}</p>
        )}
      </section>
      <section className="proof-pane">
        <div className="row">
          <h2 className="truncate">
            {card?.name || observation?.check || t("验收证据", "Evidence")}
          </h2>
          <button
            className="ml-auto"
            aria-label={t("全屏", "Fullscreen")}
            onClick={(e) => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void e.currentTarget.closest("section")?.requestFullscreen();
            }}
          >
            <Maximize2 />
          </button>
        </div>
        <div className="proof-media">
          {card?.video ? (
            <video controls src={card.video} />
          ) : image ? (
            <img src={image} alt={items[selected]} />
          ) : (
            <pre>
              {observation?.output && observation.check + " · "}
              {observation?.output ||
                row?.reason ||
                card?.sections.at(-1)?.description ||
                (visual.isLoading
                  ? t("加载中…", "Loading…")
                  : t(
                      "该条件尚无可预览的证据",
                      "No preview available for this check",
                    ))}
            </pre>
          )}
        </div>
        <span className="hint truncate">
          {observation?.at ||
            row?.steps.join(" · ") ||
            card?.steps ||
            run.events.at(-1)?.summary}
        </span>
      </section>
      <section className="delivery-summary" data-delivered={delivered}>
        <div>
          <h2 className="row">
            <CircleAlert />
            {delivered
              ? t("已创建草稿", "Draft created")
              : run.delivery?.status ||
                (run.publishDraft
                  ? t("等待交付", "Delivery pending")
                  : t("本地运行", "Local run"))}
          </h2>
          <p>
            {run.pending?.step ||
              run.delivery?.reason ||
              run.events.at(-1)?.summary ||
              run.issue.title}
          </p>
          <span>
            {run.issue.repo}　→　#{run.issue.number}
          </span>
        </div>
        <button className="primary" onClick={onOpen}>
          {run.pending
            ? t("查看审批", "Review options")
            : t("查看交付", "View delivery")}
        </button>
      </section>
    </div>
  );
}
