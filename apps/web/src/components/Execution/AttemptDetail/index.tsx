import { type Run, type T } from "@/models/Workspace.model";
import { type Attempt, label, state, time } from "../execution.model";

export function openAttempt(id: string) {
  const node = document.getElementById(id);
  const parent = node?.closest("details");
  if (parent) parent.open = true;
  node?.scrollIntoView({ block: "start" });
}
export function AttemptDetail({ a, r, t }: { a: Attempt; r: Run; t: T }) {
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
