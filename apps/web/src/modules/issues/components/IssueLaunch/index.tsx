import { useWorkspace } from "@/contexts/Workspace.context";
import { message } from "@/locales/workspace";
import { Play } from "lucide-react";
import AcceptanceCriteria from "../AcceptanceCriteria";
import WorkflowSummary from "../WorkflowSummary";
import { type StartRunProps, useStartRun } from "./startRun.hook";

export default function IssueLaunch(props: StartRunProps) {
  const {
    owner,
    issue,
    t,
    demo,
    localOnly,
    additionalBotIds = [],
    repeat,
    disabled,
  } = props;
  const {
    automatic,
    criteria,
    setCriteria,
    notes,
    setNotes,
    busy,
    recovery,
    error,
    pending,
    invalid,
    submit,
  } = useStartRun(props);
  const { flowRuntime } = useWorkspace().preferences.session;
  const cloud =
    flowRuntime === "qoder" ||
    flowRuntime === "claude-managed" ||
    flowRuntime?.startsWith("llm:");
  const draft = issue.url.includes("/-/issues/") ? "Draft MR" : "Draft PR";
  const delivery = demo
    ? t("仅模拟，不推送", "Simulation only")
    : localOnly
      ? t("仅本地，不沿用旧审批", "Local only · New approvals")
      : t("验收后推送分支并创建", "Push after acceptance and create") +
        " " +
        draft;
  const checking = recovery.recovering || !!pending;
  const blocked = busy || (!checking && (disabled || invalid));
  return (
    <form
      data-launch=""
      className="space-y-4 border-t pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!blocked) void submit();
      }}
    >
      <WorkflowSummary {...{ owner, t, additionalBotIds, delivery }} />
      <fieldset disabled={busy || checking} className="space-y-3 min-w-0">
        {automatic ? (
          <p className="hint">
            {t(
              "FlowAgent 将分析仓库，生成验收条件和回归测试。",
              "FlowAgent will inspect the repository and generate acceptance criteria and regression tests.",
            )}
          </p>
        ) : (
          <details>
            <summary className="cursor-pointer text-sm">
              {t("编辑验收条件", "Edit acceptance criteria")} ·{" "}
              {criteria.length}
            </summary>
            <AcceptanceCriteria t={t} items={criteria} onChange={setCriteria} />
          </details>
        )}
        <details>
          <summary className="cursor-pointer text-sm">
            {t("补充说明（可选）", "Additional notes (optional)")}
          </summary>
          <textarea
            aria-label={t("补充说明", "Additional notes")}
            className="mt-2 w-full"
            rows={3}
            maxLength={5000}
            placeholder={t(
              "补充目标、约束或注意事项…",
              "Goals or constraints…",
            )}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </details>
      </fieldset>
      {!demo && !localOnly && (
        <p className="hint">
          {t(
            "启动即授权在隔离分支修改、验证并发布草稿，可能触发 CI，不合并。",
            "Start authorizes edits and checks on an isolated branch and draft publication. CI may run. No merge.",
          )}
        </p>
      )}
      {!demo && cloud && (
        <p className="text-warn text-sm">
          {t(
            "云端调度服务将收到议题、说明、Bot 指令和检查记录，可能包含代码并产生费用。",
            "The cloud coordinator receives issue details, notes, bot instructions and check logs. Code may be included and charges may apply.",
          )}
        </p>
      )}
      {recovery.recovering && (
        <p role="status">
          {recovery.offline
            ? t(
                "连接恢复后自动核对，不会重复启动。",
                "Checking when reconnected. No resubmission.",
              )
            : recovery.missing
              ? t(
                  "未找到运行，请清除上次请求后重新启动。",
                  "No run found. Clear the previous request before retrying.",
                )
              : t(
                  "正在核对上次启动结果，不会重复提交。",
                  "Checking the previous request without starting another run.",
                )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-bad">
          {message(error, t)}
        </p>
      )}
      <div className="sticky bottom-0 bg-paper py-2">
        {invalid && (
          <p className="text-bad">
            {t("请检查验收条件", "Check your acceptance criteria")}
          </p>
        )}
        <button
          type="submit"
          className="primary w-full justify-center"
          aria-busy={busy}
          disabled={blocked}
        >
          <Play />
          {recovery.missing
            ? t("清除上次请求", "Clear previous request")
            : checking
              ? t("核对启动结果", "Check result")
              : busy
                ? t("正在启动…", "Starting…")
                : repeat
                  ? t("再次运行", "Run again")
                  : t("启动运行", "Start run")}
        </button>
      </div>
    </form>
  );
}
