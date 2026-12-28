import { Cloud, RefreshCw, Check, Terminal, AlertCircle } from "lucide-react";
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
    [expanded, expand] = useState(false),
    cloud = session.flowRuntime === "qoder",
    infoCloud = session.runtimes?.qoder,
    [notice, notify] = useState("");
  async function inspect(kind?: Session["flowRuntime"]) {
    check(true);
    notify("");
    try {
      const latest = kind
        ? await api.flowRuntime(kind)
        : await api.capabilities();
      update({ ...session, ...latest });
      if (kind) expand(false);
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
      <h3 className="hint">{t("本机", "This machine")}</h3>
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
      {!!session.detected?.length && (
        <p className="hint">
          {t("已检测到，暂不支持执行", "Detected, execution unsupported")} ·{" "}
          {session.detected.join(" · ")}
        </p>
      )}
      <h3 className="hint">{t("云服务", "Cloud services")}</h3>
      <div className="border rounded-xl divide-y px-4 sm:px-5">
        <div className="flex items-center gap-3 py-3 flex-wrap">
          <span className="grid size-9 place-items-center bg-tone rounded-lg shrink-0">
            <Cloud />
          </span>
          <div className="min-w-0 flex-1">
            <div className="font-medium">Qoder Cloud Agents</div>
            <div className="hint break-words">
              {session.demo
                ? t("演示模式 · 仅模拟连接", "Demo · simulated connection")
                : cloud && infoCloud?.version
                  ? infoCloud.version
                  : cloud
                    ? t("连接不可用", "Unavailable")
                    : t("未连接", "Not connected")}
            </div>
          </div>
          {cloud && !infoCloud?.reason ? (
            <span className="row text-xs">
              <Check />
              {t("已启用", "Active")}
            </span>
          ) : (
            <button
              className="border rounded-lg px-3 py-1.5 text-[13px] hover:bg-tone"
              disabled={checking}
              aria-expanded={expanded}
              onClick={() => {
                expand(!expanded);
                notify("");
              }}
            >
              {expanded ? t("取消", "Cancel") : t("连接", "Connect")}
            </button>
          )}
        </div>
        {expanded && (
          <div className="space-y-3 py-3">
            {!session.demo && (
              <>
                <p className="hint">
                  {t(
                    "请在服务端配置以下环境变量并重启 Workhub。使用未绑定工具、技能或 MCP 的专用 Agent。",
                    "Set these environment variables on the server and restart Workhub. Use a dedicated agent without tools, skills or MCP.",
                  )}
                </p>
                <code className="block text-xs break-all bg-tone p-3 rounded-lg">
                  WORKHUB_QODER_TOKEN
                  <br />
                  WORKHUB_QODER_AGENT_ID
                  <br />
                  WORKHUB_QODER_ENVIRONMENT_ID
                </code>
              </>
            )}
            <p className="text-[13px] text-warn">
              {session.demo
                ? t(
                    "仅模拟执行，不会访问 Qoder。",
                    "Simulation only. No requests go to Qoder.",
                  )
                : t(
                    "启用后，新运行会向 Qoder 发送议题、备注、验收条件、Bot 指令、执行记录和检查输出，可能包含代码并产生费用。",
                    "New runs send issues, notes, criteria, Bot instructions, history and check output to Qoder. These may include code and incur charges.",
                  )}
            </p>
            <button
              disabled={checking}
              className="rounded-lg bg-ink text-paper px-3 py-2 text-[13px]"
              onClick={() => inspect("qoder")}
            >
              {t("连接并启用", "Connect and enable")}
            </button>
          </div>
        )}
        {["Cursor Cloud Agents", "Claude Managed Agents"].map((name) => (
          <div
            key={name}
            className="flex items-center gap-3 py-3 text-muted text-[13px]"
          >
            <Cloud className="mx-2.5 shrink-0" />
            <span className="flex-1">{name}</span>
            <span className="text-xs">{t("暂未接入", "Unavailable")}</span>
          </div>
        ))}
      </div>
      {cloud && infoCloud?.reason && (
        <p role="alert" className="text-bad">
          {message(infoCloud.reason, t)}
        </p>
      )}
      <p className="hint">
        {t(
          "下次运行时用于主调度，各 Bot 的配置保持不变。",
          "Applies to the next run. Each Bot keeps its own runtime.",
        )}
      </p>
      {notice && (
        <p role="alert" className="row text-bad">
          <AlertCircle />
          {notice}
        </p>
      )}
    </section>
  );
}
