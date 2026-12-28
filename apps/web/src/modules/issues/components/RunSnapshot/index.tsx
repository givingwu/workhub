import { Workflow } from "@/components/Execution";
import { GitBranch } from "lucide-react";
import { type T, type Run, type Preview } from "@/models/Workspace.model";

export default function RunSnapshot({
  r,
  t,
}: {
  r: Preview & Partial<Run>;
  t: T;
}) {
  if (r.plan) return <Workflow r={r} t={t} />;
  return (
    <div className="space-y-3 text-[13px]">
      <p>
        {r.workflow} · {r.runtime}
      </p>
      <p className="row">
        <GitBranch />
        {r.branch} · {r.base}
      </p>
      {r.checks?.length
        ? r.checks.map((c) => (
            <details key={c.id}>
              <summary>
                {t("已配置的检查", "Configured check")} · {c.id}
                {c.requireScreenshot &&
                  t(" · 需要截图", " · Screenshot required")}
              </summary>
              <pre>{JSON.stringify(c.command, null, 2)}</pre>
            </details>
          ))
        : r.checks && (
            <p className="text-warn">
              {t(
                "未配置验证命令，请在运行完成后逐项人工验收。",
                "No check configured. Verify each condition manually after completion.",
              )}
            </p>
          )}
      <p>
        {t(
          "未记录步骤绑定与实际权限",
          "Step bindings and permissions not recorded",
        )}
      </p>
      {Object.entries(r.bots || {}).map(([k, v]) => (
        <p key={k}>
          <b className="capitalize">{r.names?.[k] || k + " Bot"}</b> · {v}
        </p>
      ))}
    </div>
  );
}
