import { Skeleton } from "@/components/Skeleton";
import type { Api, T } from "@/models/Workspace.model";
import { Sparkles, WandSparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Editor } from "../BotEditor";
import { ExtensionPicker, type Field } from "./ExtensionPicker";
type Bot = Editor["entries"][number];
type Mode = "generate" | "improve" | "recommend";
type Answer = Awaited<ReturnType<Api["assist"]>>;
export default function BotAssistant({
  bot,
  edit,
  api,
  t,
  owner,
}: {
  bot: Bot;
  edit: (patch: Partial<Bot>) => void;
  api: Api;
  t: T;
  owner: string;
}) {
  const runtime = bot.runtime === "claude" ? "claude" : "codex";
  const [mode, choose] = useState<Mode>("generate"),
    [waiting, wait] = useState(false),
    [failure, fail] = useState(""),
    [response, show] = useState<Answer>(),
    [selected, select] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  const lang = t("zh", "en") === "zh" ? "zh" : "en";
  const { name, role, instructions, skills, mcp } = bot;
  function cancel() {
    controller.current?.abort();
    controller.current = null;
    wait(false);
    show(undefined);
    fail("");
    select([]);
  }
  const [context, remember] = useState<{ bot: Bot; lang: string }>();
  const current = context?.bot === bot && context.lang === lang;
  const busy = current && waiting,
    error = current ? failure : "",
    answer = current ? response : undefined;
  useEffect(() => () => controller.current?.abort(), [bot, lang]);
  async function ask(next: Mode) {
    cancel();
    remember({ bot, lang });
    choose(next);
    wait(true);
    const request = new AbortController();
    controller.current = request;
    try {
      const response = await api.assist(
        { name, role, instructions, skills, mcp, runtime, lang, mode: next },
        request.signal,
      );
      if (!request.signal.aborted) show(response);
    } catch (e) {
      if (!request.signal.aborted)
        fail(e instanceof Error ? e.message : "ERROR");
    } finally {
      if (!request.signal.aborted) wait(false);
    }
  }
  function apply() {
    if (!answer) return;
    if (mode === "recommend") {
      const add = (field: Field) =>
        Array.from(
          new Set([
            ...bot[field],
            ...answer.suggestions
              .filter((s) => s.field === field && selected.includes(s.id))
              .map((s) => s.id),
          ]),
        );
      edit({ skills: add("skills"), mcp: add("mcp") });
    } else edit({ instructions: answer.instructions });
    cancel();
  }
  return (
    <>
      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => ask("generate")}
        >
          <Sparkles />
          {t("生成指令", "Generate")}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy || !instructions.trim()}
          onClick={() => ask("improve")}
        >
          <WandSparkles />
          {t("优化指令", "Improve")}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => ask("recommend")}
        >
          {t("推荐能力", "Recommend")}
        </button>
      </div>
      {(busy || error || answer) && (
        <div
          className="p-4 border rounded-xl space-y-3 text-sm [overflow-wrap:anywhere]"
          aria-live="polite"
        >
          <strong>
            {mode === "recommend"
              ? t("推荐能力", "Suggestions")
              : t("指令预览", "Instructions preview")}{" "}
            · {runtime}
          </strong>
          {busy && <Skeleton kind="line" />}
          {error && (
            <p className="text-bad" role="alert">
              {error === "BOT_PRIVATE"
                ? t(
                    "请移除敏感信息后重试，内容未发送。",
                    "Remove private data. Nothing was sent.",
                  )
                : error === "BOT_POLICY"
                  ? t(
                      "请检查已选能力与当前运行环境是否兼容。",
                      "Check selected capabilities for this runtime.",
                    )
                  : t(
                      "生成失败，请检查本机 CLI 登录状态后重试。",
                      "Generation failed. Check local CLI sign-in and retry.",
                    )}
            </p>
          )}
          {answer &&
            (mode === "recommend" ? (
              answer.suggestions.length ? (
                answer.suggestions.map((s) => (
                  <label className="flex gap-2" key={s.id}>
                    <input
                      type="checkbox"
                      className="mt-1 self-start"
                      checked={selected.includes(s.id)}
                      onChange={(e) =>
                        select(
                          e.target.checked
                            ? [...selected, s.id]
                            : selected.filter((i) => i !== s.id),
                        )
                      }
                    />
                    <span>
                      {s.field === "skills" ? "Skill" : "MCP"} · {s.id}
                      <span className="block text-muted">{s.reason}</span>
                    </span>
                  </label>
                ))
              ) : (
                <p>
                  {t(
                    "没有合适的新增能力。",
                    "No additional capabilities suggested.",
                  )}
                </p>
              )
            ) : (
              <p className="whitespace-pre-wrap">{answer.instructions}</p>
            ))}
          <div className="row flex-wrap">
            {answer && (
              <button
                type="button"
                className="primary"
                disabled={mode === "recommend" && !selected.length}
                onClick={apply}
              >
                {mode === "recommend"
                  ? t("应用所选", "Apply selected")
                  : t("应用指令", "Apply instructions")}
              </button>
            )}
            {!busy && (
              <button type="button" className="btn" onClick={() => ask(mode)}>
                {error ? t("重试", "Retry") : t("重新生成", "Regenerate")}
              </button>
            )}
            <button type="button" className="btn" onClick={cancel}>
              {t("取消", "Cancel")}
            </button>
          </div>
        </div>
      )}
      <ExtensionPicker {...{ bot, edit, api, t, owner, cancel }} />
    </>
  );
}
