import {
  Bot,
  CheckCircle2,
  Clock3,
  CircleX,
  ShieldCheck,
  GitBranch,
} from "lucide-react";
import { message } from "../../locales/workspace";
import { type T, type Run } from "../../models/Workspace.model";
import type { Preview } from "../../models/Workspace.model";
export type Candidate = NonNullable<Preview["plan"]>["candidates"][number];
type Attempt = NonNullable<Run["trace"]>["attempts"][number];
const time = (v: string) => new Date(v).toLocaleString();
function label(step: string, t: T) {
  return (
    {
      research: t("分析", "Research"),
      fix: t("修复", "Fix"),
      review: t("独立复核", "Review"),
      verify: t("执行检查", "Run checks"),
      summary: t("汇总结果", "Summarize"),
      finish: t("结束运行", "Finish"),
      stop: t("停止分派", "Stop"),
      complete: t("结束运行", "Complete"),
      otherwise: t("转人工", "Escalate"),
    }[step] || step
  );
}
function state(value: string, t: T) {
  return (
    {
      pending: t("等待审批", "Awaiting approval"),
      approved: t("已批准", "Approved"),
      rejected: t("已拒绝", "Rejected"),
      invalidated: t("已失效", "Expired"),
      allowed: t("允许", "Allowed"),
      blocked: t("被策略阻止", "Blocked"),
      succeeded: t("已执行", "Executed"),
      running: t("执行中", "Running"),
      failed: t("失败", "Failed"),
      interrupted: t("中断", "Interrupted"),
      cancelled: t("已取消", "Cancelled"),
      waiting: t("等待", "Waiting"),
    }[value] || value
  );
}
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
          {bot.approval === "each-write-step"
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
              <p>{c.id}</p>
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
function openAttempt(id: string) {
  const node = document.getElementById(id);
  const parent = node?.closest("details");
  if (parent) parent.open = true;
  node?.scrollIntoView({ block: "start" });
}
function AttemptDetail({ a, r, t }: { a: Attempt; r: Run; t: T }) {
  return (
    <div id={a.id} className="border-l-2 pl-3 space-y-2 py-1 scroll-mt-8">
      <b>
        {t("尝试", "Attempt")} #{a.number} · {state(a.status, t)}
      </b>
      <p className="hint">
        {time(a.started)} → {a.ended ? time(a.ended) : "…"}
      </p>
      <p>
        {t("输入", "Input")} · {r.issue.title} ·{" "}
        {r.base?.slice(0, 8) || t("未记录", "Not recorded")} ·{" "}
        {a.inputRefs?.length ?? t("未记录", "Not recorded")}{" "}
        {t("项输入引用", "input references")}
      </p>
      {a.input && (
        <>
          {a.input.checks?.length ? (
            <p>
              {t("检查", "Checks")} · {a.input.checks.join(", ")}
            </p>
          ) : null}
          {a.input.priorCheck && (
            <div className="bg-wash rounded-lg p-3 space-y-1">
              <b>
                {t("关联检查", "Related check")} #{a.input.priorCheck.number}
              </b>
              <button
                type="button"
                className="text-info text-xs underline underline-offset-2 text-left"
                onClick={() => openAttempt(a.input!.priorCheck!.attemptId)}
              >
                {t("查看检查记录", "Open check")} ·{" "}
                {a.input.priorCheck.attemptId}
              </button>
              {a.input.priorCheck.evidence.map((e) => (
                <p key={e.id} className="hint">
                  <span className={e.passed ? "text-good" : "text-bad"}>
                    {e.criterionId} ·{" "}
                    {e.passed ? t("通过", "Passed") : t("失败", "Failed")}
                  </span>{" "}
                  · {e.id}
                </p>
              ))}
              {a.input.priorCheck.evidence.find((e) => !e.passed)?.output && (
                <pre>
                  {a.input.priorCheck.evidence.find((e) => !e.passed)?.output}
                </pre>
              )}
            </div>
          )}
          <details>
            <summary>
              {t("输入摘要与引用", "Input summary and references")}
            </summary>
            <div className="space-y-2 mt-2 text-xs">
              {a.input.task && <p>{a.input.task}</p>}
              {a.input.botId && (
                <p>
                  {a.input.botId}{" "}
                  {a.input.botVersion ? " · v" + a.input.botVersion : ""}
                </p>
              )}
              {a.input.tree && (
                <p>
                  {t("输入快照", "Input snapshot")} · {a.input.tree}
                </p>
              )}
              {r.criteria.map((c, i) => (
                <p key={i}>
                  AC-{i + 1} · {c}
                </p>
              ))}
              {a.input.checks?.map((k) => (
                <pre key={k}>
                  {JSON.stringify(r.checks?.find((c) => c.id === k)?.command)}
                </pre>
              ))}
              <p className="hint">
                {t(
                  "分派时记录的引用，实际读取情况以工具日志为准。",
                  "References at dispatch. See tool logs for reads.",
                )}
              </p>
              {a.inputRefs?.map((id) => {
                const source = a.input?.sources.find((s) => s.id === id);
                return (
                  <p key={id} className="hint">
                    {source &&
                      label(source.stepId, t) +
                        " #" +
                        source.number +
                        " · " +
                        source.kind +
                        " · "}
                    {id}
                  </p>
                );
              })}
            </div>
          </details>
        </>
      )}
      {a.summary && <p className="whitespace-pre-wrap">{a.summary}</p>}
      {a.patch && (
        <details>
          <summary>{t("本次尝试的差异", "Diff for this attempt")}</summary>
          <pre>{a.patch}</pre>
        </details>
      )}
      {a.patchError && (
        <p className="text-warn">
          {a.patchError === "oversize"
            ? t(
                "本次差异超过 100000 字节，无法内联显示。",
                "Diff exceeds the 100000-byte inline limit.",
              )
            : a.patchError === "unreadable"
              ? t(
                  "差异产物无法读取或完整性校验失败。",
                  "Diff unavailable or integrity check failed.",
                )
              : t(
                  "本次没有记录差异产物。",
                  "No diff artifact was recorded.",
                )}{" "}
          {a.patchBytes && a.patchBytes + " B"}
        </p>
      )}
      {a.error && <p className="text-bad">{a.error}</p>}
      {a.evidence.map((e) => (
        <div key={e.id} className="bg-wash rounded-lg p-3 space-y-1">
          <b className={e.passed ? "text-good" : "text-bad"}>
            {e.criterionId} ·{" "}
            {e.passed
              ? t("检查通过", "Check passed")
              : t("检查失败", "Check failed")}{" "}
            · exit {e.exitCode ?? "—"}
          </b>
          {((r.tree && e.tree !== r.tree) || r.freshness === "changed") && (
            <span className="text-warn">
              {" "}
              · {t("历史快照", "Older snapshot")}
            </span>
          )}
          <p className="hint">
            {e.checkId} · {e.id} · {e.tree}
          </p>
        </div>
      ))}
      <details>
        <summary>
          {t("日志与产物", "Events & artifacts")} · {a.logs.length} /{" "}
          {a.artifacts.length}
        </summary>
        <div className="mt-2 space-y-1 hint">
          <p>{a.id}</p>
          {a.assignmentId && <p>{a.assignmentId}</p>}
          {a.logs.map((l, i) => (
            <p key={i}>
              {time(l.at)} · {l.type} {l.detail}
            </p>
          ))}
          {a.artifacts.map((f) => (
            <p key={f.id}>
              {f.kind} · {f.id}
            </p>
          ))}
        </div>
      </details>
    </div>
  );
}
export function Timeline({ r, t }: { r: Run; t: T }) {
  const trace = r.trace!;
  return (
    <div className="wrap-anywhere">
      <p className="hint pb-3">
        {trace.decisions.length} {t("轮决策", "decisions")} ·{" "}
        {trace.attempts.length} {t("次执行尝试", "execution attempts")}
      </p>
      {trace.decisions.map((d) => {
        const task = trace.assignments.find((a) => a.id === d.assignmentId);
        const attempts = trace.attempts.filter(
          (a) => a.assignmentId === task?.id && task,
        );
        const approval = r.approvals?.find((a) => a.id === d.approvalId);
        const bot = r.plan?.candidates.find((b) => b.id === task?.botId);
        const title = task
          ? bot
            ? bot.name + (task.botVersion ? " · v" + task.botVersion : "")
            : task.botId
              ? t("未记录", "Not recorded")
              : t("系统", "System")
          : "FlowAgent";
        const last = attempts.at(-1);
        const failed =
          last?.evidence.some((e) => !e.passed) ||
          ["failed", "cancelled", "interrupted"].includes(last?.status || "") ||
          ["rejected", "invalidated", "blocked"].includes(d.gate);
        const Icon = failed ? CircleX : d.ended ? CheckCircle2 : Clock3;
        return (
          <details key={d.id} className="border-t py-4 text-[13px]">
            <summary className="flex gap-3 items-start">
              <Icon
                className={
                  "mt-0.5 " +
                  (failed ? "text-bad" : d.ended ? "text-good" : "text-warn")
                }
              />
              <span className="min-w-0 grow space-y-1">
                <span className="row flex-wrap">
                  <span className="hint font-mono">
                    {String(d.cycle).padStart(2, "0")}
                  </span>
                  <strong>{label(task?.stepId || d.action, t)}</strong> ·{" "}
                  {title}
                  <span className="ml-auto hint">
                    {last
                      ? "#" +
                        last.number +
                        " · " +
                        (last.evidence.some((e) => !e.passed)
                          ? t("检查失败", "Check failed")
                          : state(last.status, t))
                      : approval
                        ? state(approval.status, t)
                        : task
                          ? t("未执行", "Not executed")
                          : state(d.gate, t)}
                  </span>
                </span>
                <span className="block font-normal text-muted line-clamp-2">
                  {d.reason}
                </span>
              </span>
            </summary>
            <div className="mt-3 pl-1 sm:pl-7 space-y-3">
              <p className="hint">
                FlowAgent · {time(d.at)}
                {d.ended ? " → " + time(d.ended) : ""}
              </p>
              <p>
                {d.reason || t("未记录公开依据", "Public reason not recorded")}
              </p>
              {task?.botId && (
                <div className="bg-wash rounded-lg p-3 space-y-2 wrap-anywhere">
                  <p className="font-medium">
                    {t("执行者", "Assigned Bot")} · {title}
                  </p>
                  <p className="hint">{task.botId}</p>
                  {!!d.stack?.length && (
                    <p className="hint">
                      {t("基准仓库特征", "Repository indicators")} ·{" "}
                      {d.stack.join(" · ")}
                    </p>
                  )}
                  {!!d.references?.length && (
                    <div className="space-y-1">
                      <b>
                        {t("分派时的检查证据", "Check evidence at dispatch")}
                      </b>
                      {d.references.map((ref) => (
                        <button
                          type="button"
                          className="block text-xs text-left underline underline-offset-2 wrap-anywhere"
                          key={ref.evidenceId}
                          onClick={() => openAttempt(ref.attemptId)}
                        >
                          <span
                            className={ref.passed ? "text-good" : "text-bad"}
                          >
                            {ref.passed
                              ? t("通过", "Passed")
                              : t("失败", "Failed")}
                          </span>{" "}
                          · {ref.evidenceId}{" "}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {task && (
                <p>
                  <b>{t("任务", "Task")}</b> ·{" "}
                  {task.task || t("未记录", "Not recorded")}
                </p>
              )}
              {approval && (
                <p>
                  {t("审批", "Approval")} · {state(approval.status, t)}{" "}
                  {approval.decisionAt && time(approval.decisionAt)}{" "}
                  {approval.comment}
                  <span className="block hint">{approval.id}</span>
                </p>
              )}
              {d.tree && (
                <p className="hint">
                  {t("观察快照", "Observed snapshot")} · {d.tree}
                </p>
              )}
              {attempts.map((a) => (
                <AttemptDetail key={a.id} {...{ a, r, t }} />
              ))}
            </div>
          </details>
        );
      })}
      {trace.attempts
        .filter((a) => !a.assignmentId)
        .map((a) => (
          <AttemptDetail key={a.id} {...{ a, r, t }} />
        ))}
    </div>
  );
}
