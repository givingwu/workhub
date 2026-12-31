import { useState } from "react";
import { Layers3, Search, CheckCheck, BookOpen } from "lucide-react";
import type { SkillActivity } from "@workhub/contracts/browser";
import type { T } from "@/models/Workspace.model";
const groups = ["loaded", "lookup", "used"] as const;
type Group = (typeof groups)[number];
function group(row: SkillActivity): Group {
  switch (row.kind) {
    case "loaded":
      return "loaded";
    case "index":
    case "document":
      return "lookup";
    default:
      return "used";
  }
}
const colors = {
  loaded: "text-sky-300",
  lookup: "text-amber-300",
  used: "text-emerald-300",
};
const icons = { loaded: Layers3, lookup: Search, used: CheckCheck };
export default function SkillsActivity({
  rows,
  t,
}: {
  rows: SkillActivity[];
  t: T;
}) {
  const [filter, setFilter] = useState<Group>();
  const labels = {
    loaded: t("自动加载", "Loaded"),
    lookup: t("主动检索", "Lookups"),
    used: t("实际使用", "Used"),
  };
  const actions = {
    loaded: labels.loaded,
    index: t("查询目录", "Index lookup"),
    document: t("阅读文档", "Document read"),
    command: t("命令成功", "Command passed"),
    mcp: t("MCP 成功", "MCP succeeded"),
    cited: t("报告引用", "Report citation"),
  };
  const shown = rows.filter((row) => !filter || group(row) === filter);
  return (
    <aside
      aria-label="Skills Activity"
      className="flex flex-col min-h-0 min-w-0 rounded-lg bg-[#18191e] text-zinc-200 overflow-hidden border border-white/10"
    >
      <div className="flex items-center gap-2 px-4 pt-3 text-sm font-semibold">
        <BookOpen className="size-4 text-indigo-300" /> Skills Activity
        <button
          type="button"
          className="ml-auto text-xs font-normal text-zinc-300 hover:text-white"
          aria-pressed={!filter}
          onClick={() => setFilter(undefined)}
        >
          {t("全部", "All")}
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1.5 px-3 py-3">
        {groups.map((key) => {
          const Icon = icons[key];
          const count = rows
            .filter((r) => group(r) === key)
            .reduce((n, r) => n + r.count, 0);
          return (
            <button
              type="button"
              key={key}
              aria-pressed={filter === key}
              onClick={() => setFilter(filter === key ? undefined : key)}
              className={
                "rounded-lg px-2 py-2 text-left bg-white/5 hover:bg-white/10 aria-pressed:ring-1 " +
                colors[key]
              }
            >
              <span className="flex items-center justify-between">
                <Icon className="size-3.5" />
                <b className="text-base tabular-nums">{count}</b>
              </span>
              <span className="text-[11px]">{labels[key]}</span>
            </button>
          );
        })}
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-3"
        key={filter ?? "all"}
      >
        {!shown.length && (
          <p className="px-1 py-4 text-xs text-zinc-400">
            {filter === "used"
              ? t(
                  "暂无执行成功或有证据的引用。",
                  "No successful executions or verified citations yet.",
                )
              : t("暂无对应技能记录。", "No matching skill activity yet.")}
          </p>
        )}
        {shown.map((row) => {
          const key = group(row),
            Icon = icons[key];
          return (
            <div
              key={[row.agent, row.kind, row.skill].join("|")}
              className="flex gap-2 py-2.5 border-t border-white/10"
            >
              <Icon className={"mt-0.5 size-3.5 shrink-0 " + colors[key]} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 text-[11px]">
                  <b className="truncate">{row.agent}</b>
                  <span className={"shrink-0 " + colors[key]}>
                    {actions[row.kind]}
                  </span>
                  <span className="ml-auto text-zinc-400 tabular-nums">
                    {row.count > 1 ? "×" + row.count : ""}
                  </span>
                </div>
                <div className="text-xs mt-1 font-mono [overflow-wrap:anywhere] text-zinc-300">
                  {row.skill || t("pstack 目录", "pstack index")}
                </div>
                {row.proof && (
                  <div className="break-all text-xs text-emerald-300">
                    {row.proof}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="border-t border-white/10 text-[11px] leading-4 px-3 py-2 text-zinc-400">
        {t(
          "按次数统计最近 64 组记录。仅成功执行或报告明确引用已读取的证据计入使用。",
          "Counts across 64 recent groups. Only successful executions or explicit citations of verified reads count as use.",
        )}
      </p>
    </aside>
  );
}
