import { useWorkspace } from "@/contexts/Workspace.context";
import { Skeleton } from "@/components/Skeleton";
import { message } from "@/locales/workspace";
import { key } from "@/models/Workspace.model";
import { runMetrics } from "@/services/RunMetrics.service";
import { Button } from "@/components/ui/Button";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import AcceptanceCriteria from "../AcceptanceCriteria";
import DeliveryPreview from "../DeliveryPreview";
import IssueBody from "../IssueBody";
import RunSnapshot from "../RunSnapshot";
import WorkflowSummary from "../WorkflowSummary";

import { type StartRunProps, useStartRun } from "./startRun.hook";
export default function StartRunDrawer(props: StartRunProps) {
  const {
    automatic,
    criteria,
    setCriteria,
    notes,
    setNotes,
    preview,
    setPreview,
    busy,
    recovery,
    error,
    unknown,
    invalid,
    submit,
  } = useStartRun(props);
  const {
    legacyRetry = false,
    localOnly = false,
    additionalBotIds = [],
    owner,
    issue,
    t,
    close,
    demo,
  } = props;
  const { flowRuntime } = useWorkspace().preferences.session;
  const counted = useRef(false);
  const ref = useRef<HTMLDialogElement>(null);
  const draftType = issue.url.includes("/-/issues/") ? "Draft MR" : "Draft PR";
  const delivery = localOnly
    ? t("仅本地 · 新运行，不沿用旧审批", "Local only · New run, new approvals")
    : demo
      ? t("仅模拟，不推送", "Simulation only")
      : t("验收通过后自动创建 ", "Create after acceptance · ") + draftType;
  useEffect(() => {
    const d = ref.current!;
    if (!counted.current) {
      runMetrics(owner, demo).record();
      counted.current = true;
    }
    d.showModal();
    return () => d.close();
  }, [owner, demo]);
  return (
    <dialog
      ref={ref}
      aria-labelledby="start"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        className="flex flex-col h-full"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <header className="row justify-between shrink-0 border-b px-4 py-4 sm:px-6">
          <h2 id="start" className="text-lg">
            {preview
              ? t("确认执行范围", "Confirm scope")
              : t("启动运行", "Start run")}
          </h2>
          <button
            className="grid size-8 place-items-center rounded-lg text-muted hover:bg-tone"
            type="button"
            disabled={busy}
            aria-label={t("关闭", "Close")}
            onClick={close}
          >
            <X className="size-5" />
          </button>
        </header>
        <div
          key={preview?.id ?? "edit"}
          className="min-h-0 grow overflow-y-auto px-4 py-5 sm:px-6 space-y-5 wrap-anywhere"
        >
          <section className="space-y-2">
            <p className="hint">
              {key(issue)} · {demo ? "Demo" : "Local Runner"}
            </p>
            <h2 className="text-lg leading-snug">{issue.title}</h2>
            <details className="text-[13px]">
              <summary className="text-muted">
                {t("议题原文", "Issue description")}
              </summary>
              <IssueBody issue={issue} t={t} />
            </details>
          </section>
          {legacyRetry && (
            <p className="rounded-lg bg-tone p-3 text-sm">
              {t(
                "从当前仓库基准创建新运行，仅带入原验收条件。请核对检查项。旧审批不会恢复，也不会推送。",
                "Start from the current repository base using only the previous criteria. Review the checks. No previous approval or remote publishing.",
              )}
            </p>
          )}
          {preview ? (
            <>
              <DeliveryPreview preview={preview} t={t} />
              <section className="space-y-2">
                <h2 className="text-sm">
                  {t("验收条件", "Acceptance criteria")}
                </h2>
                <ol className="list-decimal pl-5 space-y-1.5">
                  {preview.criteria.map((criterion, index) => (
                    <li key={index}>{criterion}</li>
                  ))}
                </ol>
              </section>
              {notes && <p className="whitespace-pre-wrap">{notes}</p>}
              <section className="panel">
                <RunSnapshot r={preview} t={t} />
              </section>
              <p className="text-warn text-[13px]">
                {demo
                  ? t("仅模拟执行", "Simulation only")
                  : preview.runtime?.startsWith("Cloud LLM ·")
                    ? t(
                        "确认后，所选云模型会收到议题、备注、验收条件、Bot 指令、执行记录和检查输出，可能包含代码并产生费用。Bot 仍在本机执行。",
                        "The cloud model receives the issue, notes, criteria, Bot instructions, history and check output, possibly including code. Charges may apply. Bots stay local.",
                      )
                    : preview.runtime?.startsWith("Qoder Cloud Agents") ||
                        preview.runtime?.startsWith("Claude Managed Agents")
                      ? t(
                          "确认后，所选云端智能体将收到议题、备注、验收条件、Bot 指令、执行记录和检查输出，可能包含代码并产生费用。Bot 仍在本机执行。",
                          "The selected cloud agent will receive the issue, notes, criteria, Bot instructions, history and check output. These may include code and incur charges. Bots still run locally.",
                        )
                      : t(
                          "将在本机创建隔离副本，由 FlowAgent 和各 Bot 选用的 CLI 处理议题和相关代码。",
                          "Creates an isolated checkout. The CLIs selected for FlowAgent and its Bots will process the issue and relevant code.",
                        )}
              </p>
            </>
          ) : (
            <>
              <WorkflowSummary
                t={t}
                owner={owner}
                additionalBotIds={additionalBotIds}
                delivery={delivery}
              />
              {automatic ? (
                <section className="space-y-2">
                  <h3 className="font-semibold">
                    {t("自动生成验收方案", "Automatic acceptance plan")}
                  </h3>
                  <p className="text-sm text-muted">
                    {t(
                      "FlowAgent 将分析议题和仓库，生成验收条件与隔离回归测试，按任务类型验证改前行为、实现改动并独立复核。",
                      "FlowAgent will inspect the issue and repository, generate isolated regression tests, verify the baseline for this task type, then coordinate implementation and independent review.",
                    )}
                  </p>
                  {(flowRuntime === "qoder" ||
                    flowRuntime === "claude-managed" ||
                    flowRuntime?.startsWith("llm:")) && (
                    <p className="text-sm text-warn">
                      {t(
                        "授权后，云端调度服务会收到议题、备注、Bot 指令和检查记录，可能包含代码并产生费用。",
                        "Authorizing sends the issue, notes, Bot instructions and check history to the cloud coordinator. This may include code and incur charges.",
                      )}
                    </p>
                  )}
                  <p className="text-sm text-warn">
                    {t(
                      "文档任务只允许修改已有 README.md。其他任务允许修改 src、lib 或 packages 下最多 6 个已有 JS、TS、React、Vue 或 CSS 文件，并在适用时运行 Chromium 验收。通过后推送分支并创建含验收条件的草稿，可能触发 CI，不合并。",
                      "Documentation tasks may edit only the existing README.md. Other tasks may edit up to six existing JS, TS, React, Vue or CSS files under src, lib or packages. Chromium checks run when applicable. After acceptance, Workhub pushes the branch and opens a draft with public criteria. CI may run. No merge.",
                    )}
                  </p>
                </section>
              ) : (
                <AcceptanceCriteria
                  t={t}
                  items={criteria}
                  onChange={setCriteria}
                />
              )}
              <label className="block font-semibold">
                {t("补充说明", "Additional instructions")}{" "}
                <span className="hint font-normal">
                  {t("（可选）", "(optional)")}
                </span>
                <textarea
                  className="block w-full mt-2 font-normal resize-y"
                  rows={3}
                  maxLength={5000}
                  placeholder={t(
                    "补充目标、约束或注意事项…",
                    "Goals or constraints…",
                  )}
                  disabled={recovery.recovering || busy}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
            </>
          )}
        </div>
        {recovery.recovering && (
          <p role="status" className="px-6 py-2 text-sm">
            {recovery.offline
              ? t(
                  "暂时无法核对运行。恢复连接后会自动重试查询，不会重新启动。",
                  "Cannot check the run yet. Workhub will retry the lookup when connected without resubmitting.",
                )
              : recovery.missing
                ? t(
                    "未找到这次运行。可返回确认后重新启动。",
                    "No run found. Go back to authorize a new run.",
                  )
                : t(
                    "正在核对上次启动结果，不会重复提交。",
                    "Checking the previous request without starting another run.",
                  )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-bad px-6 py-2">
            {message(error, t)}
          </p>
        )}
        <footer className="row shrink-0 justify-end border-t px-4 py-4 sm:px-6">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              preview && !unknown ? setPreview(undefined) : close()
            }
          >
            {preview && !unknown ? t("返回", "Back") : t("取消", "Cancel")}
          </Button>
          <Button disabled={busy || (!preview && invalid)} type="submit">
            {recovery.recovering ? (
              recovery.missing ? (
                t("返回", "Back")
              ) : (
                t("核对启动结果", "Check result")
              )
            ) : busy ? (
              automatic ? (
                t("正在分析仓库并验证方案…", "Planning and testing…")
              ) : (
                <Skeleton kind="line" />
              )
            ) : unknown ? (
              t("核对启动结果", "Check result")
            ) : preview ? (
              preview.publication ? (
                t("授权并启动", "Authorize and start")
              ) : (
                t("确认并启动", "Confirm and start")
              )
            ) : automatic ? (
              t("授权并自动运行", "Authorize and run")
            ) : (
              t("预览并确认", "Preview")
            )}
          </Button>
        </footer>
      </form>
    </dialog>
  );
}
