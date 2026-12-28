import { RefreshCw, Check, Terminal, AlertCircle } from "lucide-react";
import { useState } from "react";
import { message } from "@/locales/workspace";
import type { Session, Api, T } from "@/models/Workspace.model";

export default function FlowRuntime({
  session,
  api,
  t,
  update,
}: {
  session: Session;
  api: Api;
  t: T;
  update: (next: Session) => void;
}) {
  const [checking, check] = useState(false),
    [notice, notify] = useState("");
  async function inspect(kind?: Session["flowRuntime"]) {
    check(true);
    notify("");
    try {
      const latest = kind
        ? await api.flowRuntime(kind)
        : await api.capabilities();
      update({ ...session, ...latest });
    } catch (error) {
      notify(message((error as Error).message, t));
    } finally {
      check(false);
    }
  }
  return (
    <section className="space-y-3" aria-busy={checking}>
      <div className="row flex-wrap justify-between">
        <h2>{t("FlowAgent 运行环境", "FlowAgent runtime")}</h2>
        <button
          className="row text-[13px] text-muted hover:text-ink py-1"
          disabled={checking}
          onClick={() => inspect()}
        >
          <RefreshCw className={checking ? "motion-safe:animate-spin" : ""} />
          {t("重新检测环境", "Check runtime")}
        </button>
      </div>
      <div className="border rounded-xl divide-y px-4 sm:px-5">
        {(["codex", "claude"] as const).map((kind) => {
          const info = session.runtimes?.[kind],
            selected = (session.flowRuntime ?? "codex") === kind;
          return (
            <label
              key={kind}
              className={
                "relative flex items-center gap-3 py-4 " +
                (!info || info.reason || checking ? "" : "cursor-pointer")
              }
            >
              <span className="grid size-9 place-items-center bg-tone rounded-lg shrink-0">
                <Terminal />
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-medium">
                  {kind === "codex" ? "Codex" : "Claude Code"}
                </span>
                {info?.version && (
                  <span className="block hint mt-0.5">{info.version}</span>
                )}
                {(!info || info.reason) && (
                  <span className="block text-bad text-xs mt-1">
                    {info?.reason
                      ? message(info.reason, t)
                      : t(
                          "未检测到，请更新本地服务",
                          "Not detected. Update the local service.",
                        )}
                  </span>
                )}
              </span>
              <input
                className="peer absolute right-0 size-5 opacity-0 cursor-pointer disabled:cursor-default"
                type="radio"
                name="flow-runtime"
                checked={selected}
                disabled={checking || !info || !!info.reason}
                onChange={() => inspect(kind)}
              />
              <span
                className={
                  "grid size-[18px] shrink-0 place-items-center border rounded-full peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:opacity-50 " +
                  (selected ? "bg-ink text-paper border-ink" : "")
                }
              >
                {selected && <Check className="size-3" strokeWidth={3} />}
              </span>
            </label>
          );
        })}
      </div>
      <p className="hint">
        {t(
          "下次运行时用于主调度，各 Bot 的配置保持不变。",
          "Applies to the next run. Each Bot keeps its own runtime.",
        )}
      </p>
      {!!session.detected?.length && (
        <p className="hint">
          {t("已检测到，暂不支持执行", "Detected, execution unsupported")} ·{" "}
          {session.detected.join(" · ")}
        </p>
      )}
      {notice && (
        <p role="alert" className="row text-bad">
          <AlertCircle />
          {notice}
        </p>
      )}
    </section>
  );
}
