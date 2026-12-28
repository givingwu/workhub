import type { Preview } from "@/models/Workspace.model";
import { type Run, type T } from "@/models/Workspace.model";
import { GitBranch, ShieldCheck } from "lucide-react";
import { Capability } from "../Capability";
import { label } from "../execution.model";
export function Workflow({ r, t }: { r: Preview & Partial<Run>; t: T }) {
  const plan = r.plan!;
  return (
    <div className="space-y-4 text-[13px] wrap-anywhere">
      <strong>
        {r.workflow} ·{" "}
        {r.runtime || t("运行环境未记录", "Runtime not recorded")}
      </strong>
      <p className="row break-all">
        <GitBranch />
        {r.branch} · {r.base}
      </p>
      <p>
        {t("独立工作树", "Isolated worktree")} ·{" "}
        {r.flowId
          ? "runs/" + r.flowId + "/worktree"
          : t("确认后创建", "Created on confirmation")}
      </p>
      {plan.mode === "autonomous" ? (
        <div className="space-y-2">
          <b>{t("按验收结果动态分派", "Evidence-based assignments")}</b>
          <p>
            {t("最多分派", "Up to")}{" "}
            {plan.budget?.cycles ?? t("未记录", "Not recorded")}{" "}
            {t(
              "项任务。连续两次重复且无进展时停止，转人工复核。",
              "assignments. Two identical attempts without progress trigger human review.",
            )}
          </p>
          <p>
            {t("候选 Bot", "Candidate Bots")} ·{" "}
            {plan.candidates
              .map(
                (c) => (c.name || c.id) + (c.version ? " v" + c.version : ""),
              )
              .join(" / ")}
          </p>
        </div>
      ) : (
        <>
          <p>
            {t("最多", "Up to")}{" "}
            {plan.budget?.cycles ?? t("未记录", "Not recorded")}{" "}
            {t("轮", "cycles")} ·{" "}
            {plan.budget?.repeats ?? t("未记录", "Not recorded")}{" "}
            {t("次 / 步骤", "attempts per step")} ·{" "}
            {t("连续失败上限", "Consecutive failures")}{" "}
            {plan.budget?.failures ?? t("未记录", "Not recorded")}
          </p>
          <div className="space-y-2">
            <b>{t("允许步骤与绑定", "Allowed steps & bindings")}</b>
            {plan.steps.map((s) => {
              const bot = plan.candidates.find((c) => c.id === s.botId);
              const count = r.trace?.attempts.filter(
                (a) => a.stepId === s.id,
              ).length;
              return (
                <div key={s.id} className="row flex-wrap">
                  <span>
                    {label(s.id, t)} ·{" "}
                    {bot
                      ? bot.name + (s.botVersion ? " · v" + s.botVersion : "")
                      : s.botId
                        ? t("未记录", "Not recorded")
                        : t("系统", "System")}
                  </span>
                  <span className="ml-auto hint">
                    {count !== undefined
                      ? count
                        ? count + t(" 次尝试", " attempts")
                        : t("未执行", "Not run")
                      : s.permission}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
      <p className="row text-muted">
        <ShieldCheck />
        {t(
          "工具由执行策略限定，修改指令不会增加权限。",
          "Instructions cannot grant extra permissions.",
        )}
      </p>
      {!plan.candidates.length && (
        <p>{t("候选 Bot 未记录", "Candidate Bots not recorded")}</p>
      )}
      {plan.candidates.map((bot) => (
        <div key={bot.id} className="pt-3 border-t">
          <Capability bot={bot} t={t} compact />
          {plan.mode === "autonomous" && r.trace && (
            <p className="hint mt-2">
              {t("实际尝试", "Attempts")} ·{" "}
              {r.trace.assignments
                .filter((task) => task.botId === bot.id)
                .reduce((n, a) => n + a.attemptIds.length, 0) ||
                t("未执行", "Not run")}
            </p>
          )}
        </div>
      ))}
      <div className="border-t pt-3 space-y-2">
        <b>{t("确认启动时授权的检查", "Checks authorized on start")}</b>
        {r.checks == null ? (
          <p>{t("检查配置未记录", "Check configuration not recorded")}</p>
        ) : r.checks.length ? (
          r.checks.map((c) => (
            <div key={c.id}>
              <p>
                {c.id}
                {c.requireScreenshot &&
                  t(" · 需要截图", " · Screenshot required")}
              </p>
              <pre>{JSON.stringify(c.command, null, 2)}</pre>
            </div>
          ))
        ) : (
          <p className="text-warn">
            {t(
              "未配置业务检查，需人工核实验收条件。",
              "No business checks configured. Verify conditions manually.",
            )}
          </p>
        )}
      </div>
    </div>
  );
}
