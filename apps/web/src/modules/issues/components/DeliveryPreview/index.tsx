import type { Preview, T } from "@/models/Workspace.model";

export default function DeliveryPreview({
  preview,
  t,
}: {
  preview: Preview;
  t: T;
}) {
  const { publication, acceptancePlan } = preview;
  return (
    <>
      {acceptancePlan?.some((criterion) => criterion.steps.length) && (
        <section className="panel">
          <h2>{t("验收步骤", "Acceptance steps")}</h2>
          {acceptancePlan.map((criterion) => (
            <div key={criterion.id}>
              <b>
                {criterion.id} · {criterion.checks.join(", ")}
              </b>
              {criterion.steps.map((step, i) => (
                <p key={i}>
                  {i + 1}. {step}
                </p>
              ))}
            </div>
          ))}
        </section>
      )}
      {publication && (
        <section className="panel break-words" data-draft>
          <h2>
            {publication.previous
              ? t("授权更新已有草稿", "Authorize draft update")
              : t("授权创建草稿", "Authorize draft")}
          </h2>
          {publication.previous && (
            <a
              className="text-info underline"
              href={publication.previous}
              target="_blank"
              rel="noreferrer"
            >
              {publication.previous}
            </a>
          )}
          <b>{publication.title}</b>
          <p>
            {preview.issue.repo} · {publication.branch} → {preview.branch}
          </p>
          {preview.autoFix && (
            <p>
              {t(
                "FlowAgent 可在下列文件内自动修复、复测并安排独立复核。范围外操作另需授权。",
                "Authorize FlowAgent to repeat fixes, checks and independent review within these files. Other actions require separate permission.",
              )}
            </p>
          )}
          <ul className="space-y-1 text-[13px] font-mono">
            {publication.files.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
          <p>{preview.scope}</p>
          <p className="text-warn">
            {publication.previous
              ? t(
                  "确认启动即授权在已核对的草稿分支追加提交，更新公开验收清单，可能触发 CI。不会合并或关单。",
                  "After verification, append a commit to this draft and refresh its public checklist. CI may run. No merge or issue closure.",
                )
              : t(
                  "确认启动即授权验收通过后提交、推送新分支并创建草稿。标题、范围和验收条件将对仓库读者可见，可能触发 CI。不会合并或关单。",
                  "Starting authorizes a commit, new branch and draft after verification. Title, scope and criteria will be visible to repository readers. CI may run. No merge or issue closure.",
                )}
          </p>
        </section>
      )}
    </>
  );
}
