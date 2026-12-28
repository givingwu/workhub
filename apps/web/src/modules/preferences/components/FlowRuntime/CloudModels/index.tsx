import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Check, Cloud } from "lucide-react";
import { sessionOptions } from "@/services/Workspace.service";
import { rpc, type Payload } from "@/services/WorkhubApi.service";
import { Skeleton } from "@/components/Skeleton";
import { message } from "@/locales/workspace";
import type { Session, T } from "@/models/Workspace.model";
import { providers, modelConfig } from "@workhub/contracts/cloud";

type Change = Omit<Payload<"cloudModels">, "owner">;
export default function CloudModels({
  session,
  t,
  checking,
  enable,
}: {
  session: Session;
  t: T;
  checking: boolean;
  enable: (id: Session["flowRuntime"]) => Promise<void>;
}) {
  const { owner, flowRuntime } = session;
  const client = useQueryClient();
  const queryKey = ["cloudModels", owner];
  const models = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const result = await rpc.cloudModels({ owner }, signal);
      if (!signal.aborted && result.selected !== flowRuntime && !checking)
        void client.invalidateQueries({ queryKey: sessionOptions.queryKey });
      return result.models;
    },
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
  });
  const [adding, setAdding] = useState(false);
  const [provider, setProvider] = useState<keyof typeof providers>("OpenAI");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(change: Change) {
    setBusy(true);
    setError("");
    try {
      const { models: rows } = await rpc.cloudModels({ owner, ...change });
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, rows);
      setAdding(false);
    } catch (e) {
      setError(message((e as Error).message, t));
    } finally {
      setBusy(false);
    }
  }
  const disabled = busy || checking;
  const missing =
    flowRuntime?.startsWith("llm:") &&
    models.data &&
    !models.data.some((item) => item.id === flowRuntime);
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h3 className="hint">{t("云端模型", "Cloud models")}</h3>
        <button
          className="btn text-xs"
          aria-expanded={adding}
          disabled={disabled}
          onClick={() => {
            setAdding(!adding);
            setError("");
          }}
        >
          {!adding && <Plus />}
          {adding ? t("取消", "Cancel") : t("添加模型", "Add model")}
        </button>
      </div>
      {adding && (
        <form
          className="border rounded-xl p-4 space-y-3 text-[13px]"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const result = modelConfig.safeParse({
              provider,
              model: String(data.get("model")).trim(),
              apiKey: String(data.get("key")).trim(),
            });
            if (!result.success) {
              setError(
                t(
                  "请检查模型 ID 与 API Key 格式。",
                  "Check the model ID and API key.",
                ),
              );
              return;
            }
            void save({ add: result.data });
          }}
        >
          <div className="grid sm:grid-cols-2 gap-3">
            <label>
              {t("服务商", "Provider")}
              <select
                className="block mt-1 w-full"
                value={provider}
                disabled={busy}
                onChange={(e) => {
                  setProvider(e.target.value as keyof typeof providers);
                  setError("");
                }}
              >
                {Object.keys(providers).map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              {t("模型 ID", "Model ID")}
              <input
                key={provider}
                name="model"
                className="block mt-1 w-full"
                placeholder={t(
                  "输入服务商提供的模型 ID",
                  "Enter provider model ID",
                )}
                required
                disabled={busy}
              />
            </label>
          </div>
          <label className="block">
            API Key
            <input
              key={provider}
              className="block w-full mt-1"
              name="key"
              type="password"
              autoComplete="new-password"
              required
              disabled={busy}
            />
          </label>
          <p className="hint break-words">
            {t(
              "验证会向以下地址发送固定测试请求，可能计费。密钥按账号保存在本机文件中，重复添加同一模型会更新密钥。",
              "Verification sends a fixed test prompt and may incur charges. Keys are stored in local files per account. Adding the same model replaces its key.",
            )}{" "}
            <span className="wrap-anywhere">{providers[provider]}</span>
          </p>
          <button className="btn bg-ink text-paper" disabled={disabled}>
            {busy
              ? t("验证中…", "Verifying…")
              : t("验证并保存", "Verify and save")}
          </button>
        </form>
      )}
      {error && (
        <p className="text-bad text-sm" role="alert">
          {error}
        </p>
      )}
      {models.isPending ? (
        <Skeleton kind="line" />
      ) : models.isError ? (
        <p role="alert" className="hint">
          {t("无法读取模型。", "Could not load models.")}{" "}
          <button className="btn" onClick={() => void models.refetch()}>
            {t("重试", "Retry")}
          </button>
        </p>
      ) : models.data.length === 0 ? (
        !adding && <p className="hint">{Object.keys(providers).join(" · ")}</p>
      ) : (
        <>
          <div className="border divide-y rounded-xl px-4">
            {models.data.map((item) => (
              <div
                className="flex flex-wrap items-center gap-3 py-3 text-[13px]"
                key={item.id}
              >
                <Cloud className="text-muted" />
                <div className="min-w-24 flex-1 wrap-anywhere">
                  <div className="font-medium">{item.provider}</div>
                  <div className="hint">{item.model}</div>
                </div>
                {flowRuntime === item.id ? (
                  <span className="row text-xs">
                    <Check />
                    {t("已启用", "Active")}
                  </span>
                ) : (
                  <>
                    <button
                      className="btn"
                      disabled={disabled}
                      onClick={() => void enable(item.id)}
                    >
                      {t("启用", "Enable")}
                    </button>
                    <button
                      disabled={disabled}
                      className="text-muted hover:text-bad"
                      onClick={() => {
                        if (
                          window.confirm(
                            t(
                              "确认移除此模型和本机密钥？",
                              "Remove this model and its local key?",
                            ) +
                              " " +
                              item.model,
                          )
                        )
                          void save({ remove: item.id });
                      }}
                    >
                      {t("移除", "Remove")}
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
          <p className="text-warn text-xs">
            {t(
              "启用后，新运行会将议题、备注、验收条件、Bot 指令、历史和检查输出发给所选服务商，可能含代码并产生费用。",
              "New runs send issues, notes, criteria, Bot instructions, history and check output to the enabled provider. These may include code and incur charges.",
            )}
          </p>
        </>
      )}
      {missing && (
        <p role="alert" className="text-bad text-sm">
          {message("CLOUD_CONFIG", t)}
        </p>
      )}
    </>
  );
}
