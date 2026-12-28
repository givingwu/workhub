import { message } from "@/locales/workspace";
import { type T } from "@/models/Workspace.model";
import { Bot } from "lucide-react";
import { type Candidate, label } from "../execution.model";

export function Capability({
  bot,
  t,
  compact = false,
  showExtensions = true,
}: {
  bot: Candidate;
  t: T;
  compact?: boolean;
  showExtensions?: boolean;
}) {
  const purpose = {
    research: t(
      "定位问题，分析影响范围和验证方法。",
      "Investigate causes, impact and verification.",
    ),
    fix: t(
      "在独立工作树内实施批准的改动。",
      "Implement approved changes in the isolated worktree.",
    ),
    review: t(
      "独立检查代码差异和验收证据。",
      "Independently review the diff and evidence.",
    ),
  }[bot.role ?? ""];
  const unknown = t("未记录", "Not recorded");
  return (
    <div className="space-y-2.5">
      <div className="row flex-wrap">
        <Bot />
        <strong>{bot.name || bot.id || unknown}</strong>
        <span className="hint">
          {bot.role ? label(bot.role, t) : unknown} ·{" "}
          {bot.version
            ? "v" + bot.version
            : t("版本未记录", "Version not recorded")}{" "}
          · {bot.id}
        </span>
        <span
          className={
            "ml-auto text-xs font-medium " +
            (bot.available == null
              ? "text-muted"
              : bot.available
                ? "text-good"
                : "text-bad")
          }
        >
          {bot.available == null
            ? t("可用状态未记录", "Availability not recorded")
            : bot.available
              ? t("可用", "Available")
              : t("不可用", "Unavailable")}
        </span>
      </div>
      {bot.available === false && (
        <p className="text-bad">
          {bot.reason
            ? message(bot.reason, t)
            : t("不可用原因未记录", "Reason not recorded")}
        </p>
      )}
      <p className="text-[13px]">{purpose}</p>
      <div className="row flex-wrap text-xs text-muted">
        <span>
          {bot.runtime?.version ||
            bot.runtime?.kind ||
            t("运行环境未记录", "Runtime not recorded")}
          {bot.runtime?.timeoutMinutes &&
            " · " + bot.runtime.timeoutMinutes + " min"}
        </span>
        <span>
          ·{" "}
          {bot.writeScope === "worktree"
            ? t("仅隔离工作树", "Isolated worktree only")
            : bot.writeScope === "none"
              ? t("只读", "Read only")
              : t("写入范围未记录", "Write scope not recorded")}
        </span>
        <span>
          ·{" "}
          {bot.approval === "run-scope"
            ? t("本次运行已限定文件范围", "Scoped to listed files")
            : bot.approval === "each-write-step"
              ? t("每次写入步骤单独审批", "Approve each write step")
              : bot.approval === "read-only"
                ? t("无写入授权", "No writes")
                : t("审批策略未记录", "Approval policy not recorded")}
        </span>
      </div>
      <div className="flex gap-1.5 flex-wrap">
        {showExtensions &&
          bot.skills?.map((s) => (
            <code className="rounded-md bg-tone px-2 py-1 text-xs" key={s.id}>
              Skill · {s.name}
            </code>
          ))}
        {showExtensions &&
          bot.mcp?.map((m) => (
            <code
              className="rounded-md bg-tone px-2 py-1 text-xs"
              key={m.serverId}
            >
              MCP · {m.serverId}.{m.tools.join(", ")}
            </code>
          ))}
        {bot.tools == null && (
          <span className="hint">
            {t("工具权限未记录", "Tool permissions not recorded")}
          </span>
        )}
        {bot.tools?.map((tool) => (
          <code key={tool} className="rounded-md bg-tone px-2 py-1 text-xs">
            {tool}
          </code>
        ))}
        {bot.conditionalTools?.map((tool) => (
          <code key={tool} className="rounded-md bg-tone px-2 py-1 text-xs">
            {tool} {t("有产物时", "if present")}
          </code>
        ))}
      </div>
      {compact && (
        <details className="text-xs">
          <summary>{t("冻结指令", "Instructions")}</summary>
          <p className="mt-2 whitespace-pre-wrap">
            {bot.instructions || t("未记录", "Not recorded")}
          </p>
        </details>
      )}
    </div>
  );
}
