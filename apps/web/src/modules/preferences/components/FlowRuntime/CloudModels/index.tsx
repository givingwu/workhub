import { useState } from "react";
import { Plus } from "lucide-react";
import {
  providers,
  mainlandProviders,
  modelConfig,
} from "@workhub/contracts/cloud";
import type { T } from "@/models/Workspace.model";
import type { useCloudModels } from "../cloud-models.hook";
export default function CloudModels({
  t,
  checking,
  directory,
}: {
  t: T;
  checking: boolean;
  directory: ReturnType<typeof useCloudModels>;
}) {
  const { setError, busy, save } = directory;
  const [adding, setAdding] = useState(false);
  const [provider, setProvider] = useState<keyof typeof providers>("DeepSeek");
  const disabled = busy || checking;
  return (
    <>
      {" "}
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
            void save({ add: result.data }).then((ok) => {
              if (ok) setAdding(false);
            });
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
                <optgroup label={t("中国大陆", "Mainland China")}>
                  {Object.entries(mainlandProviders).map(([id, label]) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t("国际", "International")}>
                  {Object.keys(providers)
                    .filter((id) => !Object.hasOwn(mainlandProviders, id))
                    .map((id) => (
                      <option key={id}>{id}</option>
                    ))}
                </optgroup>
              </select>
            </label>
            <label>
              {t("模型 ID", "Model ID")}
              <input
                key={provider}
                name="model"
                className="block mt-1 w-full"
                placeholder={
                  provider === "Volcengine"
                    ? t("模型 ID 或 ep-… 接入点", "Model or ep-… endpoint ID")
                    : t("输入服务商提供的模型 ID", "Enter provider model ID")
                }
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
      {!adding && (
        <p className="hint">
          {t(
            "支持 DeepSeek、通义千问、Kimi、智谱、豆包等。验证通过后，在上方选择模型。",
            "Supports DeepSeek, Qwen, Kimi, GLM, Doubao and more. Select the saved model above.",
          )}
        </p>
      )}
    </>
  );
}
