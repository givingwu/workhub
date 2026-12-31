import type { Run, T } from "@/models/Workspace.model";

export default function SkillEvidence({ run, t }: { run: Run; t: T }) {
  const trace = run.trace;
  if (!trace) return null;
  const stages = new Map([
    ["skill.selected", t("已选择", "Selected")],
    ["skill.loaded", t("已加载", "Loaded")],
    ["skill.document", t("已读取文档", "Document read")],
    ["skill.cited", t("已引用产物", "Artifact cited")],
  ]);
  const attempts = trace.attempts.flatMap((attempt) => {
    const records = new Map<string, Set<string>>();
    for (const log of attempt.logs) {
      const stage = stages.get(log.type);
      if (!stage || !log.detail) continue;
      const [id, ...proof] = log.detail.split(" · ");
      const entries = records.get(id) ?? new Set<string>();
      entries.add([stage, ...proof].join(" · "));
      records.set(id, entries);
    }
    if (!records.size) return [];
    const assignment = trace.assignments.find(
      (a) => a.id === attempt.assignmentId,
    );
    const bot = run.plan?.candidates.find((b) => b.id === assignment?.botId);
    const decision = trace.decisions.find(
      (d) => d.id === assignment?.decisionId,
    );
    return [
      <section key={attempt.id} className="border-t pt-3 space-y-2">
        <h3 className="font-semibold">
          {bot?.name ?? assignment?.botId ?? attempt.stepId} ·{" "}
          {t("尝试", "Attempt")} #{attempt.number}
        </h3>
        {decision && <p>{decision.reason}</p>}
        {[...records].map(([id, entries]) => (
          <div key={id} className="rounded-md bg-wash p-2">
            <code>{id}</code>
            <p className="hint">{[...entries].join(" → ")}</p>
          </div>
        ))}
      </section>,
    ];
  });
  if (!attempts.length) return null;
  return (
    <details
      className="panel space-y-3 [overflow-wrap:anywhere] text-sm"
      data-skills=""
    >
      <summary className="cursor-pointer font-semibold">
        {t("技能记录", "Skill activity")} · {attempts.length}{" "}
        {t("次尝试", "attempts")}
      </summary>
      <p className="hint">
        {t(
          "加载仅表示指令已传入。产物引用需匹配本次尝试成功读取的记录。",
          "Loading confirms instruction delivery only. Citations must match artifacts read during the same attempt.",
        )}
      </p>
      {attempts}
    </details>
  );
}
