import { useEffect, useState } from "react";
import { Activity, Clock3, Code2, ScanSearch, Workflow } from "lucide-react";
import type { MonitorFrame } from "@workhub/contracts/browser";
import type { T } from "@/models/Workspace.model";

export function RunActivity({
  frames,
  large,
  t,
}: {
  frames: MonitorFrame[];
  large: boolean;
  t: T;
}) {
  const [since] = useState(Date.now);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const latest = frames.at(-1);
  const activity = frames.findLast((f) => f.kind === "activity");
  const [phase, count] = activity?.text.split(" ") ?? [];
  const checking = latest?.kind === "tests" || latest?.kind === "browser";
  const waiting = checking && / · (PASS|FAIL) · /.test(latest.text);
  const [Icon, label] =
    checking && !waiting
      ? ([Activity, t("执行验证", "Running checks")] as const)
      : !waiting && phase === "verification"
        ? ([
            ScanSearch,
            t(
              "独立复核 · 核对变更与测试证据",
              "Reviewing changes and test evidence",
            ),
          ] as const)
        : !waiting && phase === "implementation"
          ? ([Code2, t("实现功能", "Implementing changes")] as const)
          : !waiting && phase === "analysis"
            ? ([ScanSearch, t("分析任务", "Analyzing task")] as const)
            : ([Workflow, t("协调下一步", "Coordinating next step")] as const);
  const age = Math.max(0, Math.floor((now - (latest?.at ?? since)) / 1000));
  return (
    <span
      className={
        "flex items-center gap-2 shrink-0 bg-sky-400/10 text-sky-200 " +
        (large ? "px-4 py-3 text-xs" : "px-2 py-1 text-[10px]")
      }
    >
      <Icon className="size-4 motion-safe:animate-pulse shrink-0" />
      <b className="truncate">{label}</b>
      {!checking && Number(count) > 0 && (
        <span className="shrink-0">
          {count} {t("次工具调用", "tool calls")}
        </span>
      )}
      <span className="ml-auto flex items-center gap-1 shrink-0 tabular-nums">
        <Clock3 className="size-3" />
        {large && t("距上次更新", "Since update")} {age}s
      </span>
    </span>
  );
}
