import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";
import type { T } from "@/models/Workspace.model";
import { compareChecks, observedValue, type Criterion } from "./comparison";

type Props = {
  row: Criterion;
  t: T;
  images?: (string | undefined)[];
  zoom?: (src: string, alt: string) => void;
};

export default function EvidenceComparison({ row, t, images, zoom }: Props) {
  const groups = compareChecks(row);
  return groups.map(({ check, before, current }) => (
    <div key={check} className="space-y-2" data-comparison={check}>
      {groups.length > 1 && <p className="text-sm font-semibold">{check}</p>}
      <div
        className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))]"
        data-pair=""
      >
        {[before, current].map((item, index) => {
          const label = index ? t("当前", "Current") : t("修改前", "Baseline");
          const status = item
            ? item.passed
              ? t("通过", "Passed")
              : t("失败", "Failed")
            : index
              ? t("未验证", "Unverified")
              : t("无基线", "No baseline");
          const Icon = item
            ? item.passed
              ? CheckCircle2
              : XCircle
            : CircleDashed;
          const src = item && groups.length === 1 ? images?.[index] : undefined;
          const value = item && observedValue(item);
          const alt = row.id + " · " + label + " · " + status;
          return (
            <div
              key={index}
              className="rounded-lg border bg-wash p-3 min-w-0 space-y-2"
            >
              <div className="flex justify-between items-center gap-2 text-sm font-semibold">
                <span>{label}</span>
                <span
                  className={
                    "inline-flex items-center gap-1 " +
                    (!item
                      ? "text-muted"
                      : item.passed
                        ? "text-good"
                        : "text-bad")
                  }
                >
                  <Icon size={15} aria-hidden="true" />
                  {status}
                </span>
              </div>
              {item && (
                <>
                  <code className="block text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {value || t("没有输出", "No output")}
                  </code>
                  {src && zoom && (
                    <button
                      type="button"
                      className="block w-full cursor-zoom-in"
                      onClick={() => zoom(src, alt)}
                    >
                      <img
                        src={src}
                        alt={alt}
                        className="w-full max-h-80 object-contain rounded border"
                      />
                    </button>
                  )}
                  <details className="text-xs [overflow-wrap:anywhere]">
                    <summary className="text-muted cursor-pointer">
                      {t("查看日志", "View log")} · {item.tree.slice(0, 8)} ·{" "}
                      {t("退出码", "Exit")} {item.exit ?? "—"}
                    </summary>
                    <p className="mt-2">
                      {item.at} · {item.attempt} · {item.id}
                    </p>
                    <p>
                      {item.tree} · {item.artifacts.join(", ")}
                    </p>
                    {item.output && item.output !== value && (
                      <pre className="whitespace-pre-wrap mt-2">
                        {item.output}
                      </pre>
                    )}
                  </details>
                </>
              )}
              {!item && index === 1 && (
                <p className="hint">
                  {t(
                    "当前快照还没有可用的复测结果。",
                    "No retest is available for this snapshot.",
                  )}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  ));
}
