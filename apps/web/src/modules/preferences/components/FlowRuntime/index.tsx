import {
  managedAgents,
  isManagedAgent,
  type ManagedAgent,
} from "@workhub/contracts/cloud";
import { Skeleton } from "@/components/Skeleton";
import { useCloudModels } from "./cloud-models.hook";
import CloudModels from "./CloudModels";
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
    [expanded, expand] = useState<ManagedAgent>(),
    [notice, notify] = useState("");
  const directory = useCloudModels(session, checking, t);
  const { models, busy, error, save } = directory;
  const current = session.flowRuntime ?? "codex";
  const disabled = checking || busy;
  async function inspect(kind?: Session["flowRuntime"]) {
    check(true);
    notify("");
    try {
      const latest = kind
        ? await api.flowRuntime(kind)
        : await api.capabilities();
      update({ ...session, ...latest });
      if (kind) expand(undefined);
      else if (!session.demo) void models.refetch();
    } catch (error) {
      notify(message((error as Error).message, t));
    } finally {
      check(false);
    }
  }
  return (
    <section className="space-y-3" aria-busy={checking}>
      <div className="row flex-wrap justify-between">
        <h2>{t("Agent 运行环境", "Agent runtime")}</h2>
        <button
          className="row text-[13px] text-muted hover:text-ink py-1"
          disabled={disabled}
          onClick={() => inspect()}
        >
          <RefreshCw className={checking ? "motion-safe:animate-spin" : ""} />
          {t("重新检测环境", "Check runtime")}
        </button>
      </div>
      <fieldset
        className="border rounded-xl divide-y px-4 sm:px-5 min-w-0"
        disabled={disabled}
        aria-label={t("选择运行环境", "Select runtime")}
      >
        {(["codex", "claude", "agy"] as const).map((id) => {
          const info = session.runtimes?.[id];
          return (
            <RuntimeOption
              key={id}
              id={id}
              selected={current === id}
              choose={inspect}
              name={
                id === "codex"
                  ? "Codex"
                  : id === "agy"
                    ? "AGY · Antigravity"
                    : "Claude Code"
              }
              detail={info?.version}
              problem={
                !info
                  ? t("未检测到", "Not detected")
                  : info.reason
                    ? message(info.reason, t)
                    : undefined
              }
            />
          );
        })}
        {!session.demo && models.isPending && (
          <div className="py-4">
            <Skeleton kind="line" />
          </div>
        )}
        {models.data?.map(({ id, provider, model }) => (
          <div key={id} className="row">
            <RuntimeOption
              id={id}
              selected={current === id}
              choose={inspect}
              name={model}
              detail={provider + " · " + t("云端模型", "Cloud model")}
            />
            {current !== id && (
              <button
                className="text-xs text-muted hover:text-bad shrink-0"
                onClick={() => {
                  if (
                    window.confirm(
                      t(
                        "确认移除此模型和本机密钥？",
                        "Remove this model and its local key?",
                      ) +
                        " " +
                        model,
                    )
                  )
                    void save({ remove: id });
                }}
              >
                {t("移除", "Remove")}
              </button>
            )}
          </div>
        ))}
        {isManagedAgent(current) && (
          <RuntimeOption
            id={current}
            selected
            choose={inspect}
            name={managedAgents[current]}
            detail={session.runtimes?.[current]?.version}
            problem={
              session.runtimes?.[current]?.reason
                ? message(session.runtimes[current].reason, t)
                : undefined
            }
          />
        )}
      </fieldset>
      {models.isError && (
        <p role="alert" className="hint">
          {t("无法读取模型。", "Could not load models.")}{" "}
          <button className="btn" onClick={() => void models.refetch()}>
            {t("重试", "Retry")}
          </button>
        </p>
      )}
      {current.startsWith("llm:") &&
        models.data &&
        !models.data.some((i) => i.id === current) && (
          <p role="alert" className="text-bad">
            {message("CLOUD_CONFIG", t)}
          </p>
        )}
      {!!models.data?.length && (
        <p className="text-warn text-xs">
          {t(
            "选择云模型后，新运行会将议题、备注、验收条件、Bot 指令、历史和检查输出发给所选服务商，可能含代码并产生费用。",
            "New runs send issues, notes, criteria, Bot instructions, history and check output to the selected cloud provider. These may include code and incur charges.",
          )}
        </p>
      )}
      {!!session.detected?.length && (
        <p className="hint">
          {t("已检测到，暂不支持执行", "Detected, execution unsupported")} ·{" "}
          {session.detected.join(" · ")}
        </p>
      )}
      {!session.demo && (
        <CloudModels
          key={session.owner}
          t={t}
          checking={checking}
          directory={directory}
        />
      )}
      {error && (
        <p role="alert" className="text-bad">
          {error}
        </p>
      )}
      <h3 className="hint">{t("云端智能体", "Cloud agents")}</h3>
      <div className="border rounded-xl divide-y px-4 sm:px-5">
        {(Object.keys(managedAgents) as ManagedAgent[]).map((kind) => {
          const cloud = current === kind,
            infoCloud = session.runtimes?.[kind],
            open = kind === expanded;
          return (
            <div key={kind}>
              <div className="flex items-center gap-3 py-3 flex-wrap">
                <span className="grid size-9 place-items-center bg-tone rounded-lg shrink-0">
                  <Cloud />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{managedAgents[kind]}</div>
                  <div className="hint break-words">
                    {session.demo
                      ? t(
                          "演示模式 · 仅模拟连接",
                          "Demo · simulated connection",
                        )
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
                    disabled={disabled}
                    aria-expanded={open}
                    aria-label={
                      (open ? t("取消", "Cancel") : t("连接", "Connect")) +
                      " " +
                      managedAgents[kind]
                    }
                    onClick={() => {
                      expand(open ? undefined : kind);
                      notify("");
                    }}
                  >
                    {open ? t("取消", "Cancel") : t("连接", "Connect")}
                  </button>
                )}
              </div>
              {open && (
                <div className="space-y-3 py-3 border-t">
                  {!session.demo && (
                    <>
                      <p className="hint">
                        {t(
                          "在 Workhub 数据目录保存 FILE.json（权限 600），重新连接即可生效。请使用没有工具、技能或 MCP 的专用 Agent。",
                          "Save FILE.json in the Workhub data directory (mode 600), then reconnect. Use a dedicated agent without tools, skills or MCP.",
                        ).replace("FILE", kind)}
                      </p>
                      <code className="block text-xs break-all bg-tone p-3 rounded-lg">
                        {
                          '{"token":"…","agent":"agent_…","environment":"env_…"}'
                        }
                      </code>
                    </>
                  )}
                  <p className="text-[13px] text-warn">
                    {session.demo
                      ? t(
                          "仅模拟执行，不会访问云端智能体。",
                          "Simulation only. No requests go to this cloud agent.",
                        )
                      : t(
                          "启用后，新运行会向云端智能体发送议题、备注、验收条件、Bot 指令、执行记录和检查输出，可能包含代码并产生费用。",
                          "New runs send issues, notes, criteria, Bot instructions, history and check output to this cloud agent. These may include code and incur charges.",
                        )}
                  </p>
                  <button
                    disabled={disabled}
                    className="rounded-lg bg-ink text-paper px-3 py-2 text-[13px]"
                    onClick={() => inspect(kind)}
                  >
                    {t("连接并启用", "Connect and enable")}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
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

function RuntimeOption({
  id,
  name,
  detail,
  problem,
  selected,
  choose,
}: {
  id: NonNullable<Session["flowRuntime"]>;
  name: string;
  detail?: string;
  problem?: string;
  selected: boolean;
  choose: (id: Session["flowRuntime"]) => Promise<void>;
}) {
  const Icon =
    id === "codex" || id === "claude" || id === "agy" ? Terminal : Cloud;
  return (
    <label className="relative flex gap-3 flex-1 min-w-0 items-center py-4 cursor-pointer has-disabled:cursor-default">
      <span className="grid size-9 place-items-center rounded-lg bg-tone shrink-0">
        <Icon />
      </span>
      <span className="flex-1 min-w-0 wrap-anywhere">
        <span className="font-medium">{name}</span>
        <span className="block hint mt-0.5">{detail}</span>
        {problem && <span className="block text-bad text-xs">{problem}</span>}
      </span>
      <input
        className="peer absolute right-0 size-5 opacity-0 cursor-pointer disabled:cursor-default"
        type="radio"
        name="flow-runtime"
        value={id}
        checked={selected}
        disabled={!!problem}
        onChange={() => void choose(id)}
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
}
