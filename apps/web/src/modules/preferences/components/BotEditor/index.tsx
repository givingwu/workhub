import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Capability } from "@/components/Execution";
import { message } from "@/locales/workspace";
import { type Api, type Session, type T } from "@/models/Workspace.model";
import { Skeleton } from "@/components/Skeleton";
type SavedEntry = NonNullable<Session["editor"]>["entries"][number];
type Entry = Omit<SavedEntry, "version"> & Partial<Pick<SavedEntry, "version">>;
export type Editor = Omit<NonNullable<Session["editor"]>, "entries"> & {
  entries: Entry[];
};
export default function BotEditor({
  session,
  update,
  api,
  t,
}: {
  session: Session;
  update: (s: Session) => void;
  api: Api;
  t: T;
}) {
  const [draft, set] = useState<Editor | undefined>(session.editor),
    [pending, wait] = useState(false),
    [error, fail] = useState(""),
    [saved, done] = useState(false);
  if (!draft)
    return (
      <div className="space-y-4">
        {session.candidates.map((bot) => (
          <section className="panel" key={bot.id}>
            <Capability bot={bot} t={t} compact />
          </section>
        ))}
        <p role="alert">
          {t(
            "Bot 配置不可用，请更新工作台服务后刷新。",
            "Update the Workhub server and reload to edit Bots.",
          )}
        </p>
      </div>
    );
  const { entries, bindings } = draft;
  function change(next: Editor) {
    set(next);
    fail("");
    done(false);
  }
  function edit(b: Entry, patch: Partial<Entry>) {
    change({
      ...draft!,
      entries: entries.map((e) => (e === b ? { ...e, ...patch } : e)),
    });
  }
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending) return;
        wait(true);
        fail("");
        done(false);
        try {
          const res = await api.bots({
            editor: {
              ...draft,
              entries: draft.entries.map(
                ({ version: _version, ...entry }) => entry,
              ),
            },
          });
          update({ ...session, ...res });
          set(res.editor);
          done(true);
        } catch (e) {
          fail((e as Error).message);
        } finally {
          wait(false);
        }
      }}
    >
      <fieldset disabled={pending} className="space-y-5 min-w-0">
        {Object.keys(bindings).map((role) => {
          const group = entries.filter((b) => b.role === role),
            builtin = group[0];
          const invalid = !group.some(
            (b) => b.id === bindings[role] && b.enabled,
          );
          return (
            <div key={role} className="space-y-3">
              <div className="row flex-wrap">
                <h2 className="capitalize mr-auto">{role}</h2>
                <label className="row max-w-full">
                  {t("默认", "Default")}
                  <select
                    className="max-w-48"
                    aria-label={role + " default"}
                    value={bindings[role]}
                    onChange={(e) =>
                      change({
                        ...draft,
                        bindings: { ...bindings, [role]: e.target.value },
                      })
                    }
                  >
                    {invalid && (
                      <option disabled value={bindings[role]}>
                        {t("绑定失效", "Unavailable")}
                      </option>
                    )}
                    {group
                      .filter((b) => b.enabled)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name || role + " Bot"} · {b.id.slice(0, 10)}
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const id = "new-" + crypto.randomUUID();
                    change({
                      ...draft,
                      entries: [
                        ...entries,
                        {
                          ...builtin,
                          id,
                          name: "",
                          version: undefined,
                          skills: [],
                          mcp: [],
                        },
                      ],
                    });
                    requestAnimationFrame(() =>
                      document.getElementById(id)?.focus(),
                    );
                  }}
                >
                  <Plus />
                  {t("新建", "New")} {role} Bot
                </button>
              </div>
              {invalid && (
                <p className="text-bad" role="alert">
                  {message("BOT_BINDING", t)}
                </p>
              )}
              {group.map((b) => {
                const cap = session.roster?.find((c) => c.id === b.id);
                const toggle = (
                  field: "skills" | "mcp",
                  id: string,
                  title: string,
                ) => (
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={b[field].includes(id)}
                      onChange={(e) =>
                        edit(b, {
                          [field]: e.target.checked
                            ? [...b[field], id]
                            : b[field].filter((v) => v !== id),
                        })
                      }
                    />
                    {title}
                  </label>
                );
                return (
                  <section className="panel" key={b.id}>
                    {cap ? (
                      <Capability bot={cap} t={t} showExtensions={false} />
                    ) : (
                      <h2>{t("新建 Bot", "New Bot")}</h2>
                    )}
                    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                      <label className="hint">
                        {t("自定义名称", "Custom name")}
                        <input
                          className="block w-full mt-2 text-ink text-sm"
                          id={b.id}
                          required={b !== builtin}
                          value={b.name}
                          maxLength={48}
                          placeholder={role + " Bot"}
                          onChange={(e) => edit(b, { name: e.target.value })}
                        />
                      </label>
                      <label className="hint">
                        Runtime
                        <select
                          className="block mt-2 text-ink text-sm"
                          value={b.runtime}
                          onChange={(e) => edit(b, { runtime: e.target.value })}
                        >
                          <option value="codex">Codex CLI</option>
                          <option value="claude">Claude Code</option>
                        </select>
                      </label>
                    </div>
                    <label className="block hint">
                      {t("角色指令", "Instructions")}
                      <textarea
                        aria-label={
                          (b === builtin ? role : b.name) + " instructions"
                        }
                        required
                        maxLength={1000}
                        rows={role === "review" ? 5 : 2}
                        className="block mt-2 w-full min-h-20 max-h-80 [field-sizing:content] text-ink text-sm"
                        value={b.instructions}
                        onChange={(e) =>
                          edit(b, { instructions: e.target.value })
                        }
                      />
                    </label>
                    <details className="border-t pt-3 text-[13px]">
                      <summary className="text-muted hover:text-ink">
                        {t("高级设置", "Advanced settings")}
                      </summary>
                      <div className="mt-4 space-y-4">
                        <fieldset className="min-w-0">
                          <legend className="mb-2 font-semibold">Skills</legend>
                          <div className="row flex-wrap gap-4">
                            {toggle(
                              "skills",
                              "evidence",
                              t("引用证据", "Cite evidence"),
                            )}
                            {toggle(
                              "skills",
                              "regression",
                              t("回归分析", "Regression analysis"),
                            )}
                          </div>
                        </fieldset>
                        <fieldset className="min-w-0">
                          <legend className="mb-2 font-semibold">MCP</legend>
                          {toggle(
                            "mcp",
                            "node_version",
                            "workhub.node_version",
                          )}
                        </fieldset>
                      </div>
                    </details>
                    {b !== builtin && (
                      <div className="row border-t pt-3">
                        <label className="row">
                          <input
                            type="checkbox"
                            checked={b.enabled}
                            onChange={(e) =>
                              edit(b, { enabled: e.target.checked })
                            }
                          />
                          {t("启用", "Enabled")}
                        </label>
                        <button
                          type="button"
                          className="btn ml-auto text-bad"
                          onClick={() =>
                            change({
                              ...draft,
                              entries: entries.filter((e) => e !== b),
                            })
                          }
                        >
                          <Trash2 />
                          {t("删除", "Delete")}
                        </button>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          );
        })}
      </fieldset>
      <div className="sticky bottom-0 bg-paper border rounded-xl p-3 row flex-wrap shadow-sm">
        {error && (
          <span role="alert" className="text-bad">
            {message(error, t)}
          </span>
        )}
        {saved && (
          <span role="status" className="text-good">
            {t("已保存，下次运行生效", "Saved for future runs")}
          </span>
        )}
        {pending && <Skeleton kind="line" />}
        <button
          type="button"
          className="btn ml-auto"
          disabled={pending}
          onClick={() =>
            error === "BOT_STALE" ? location.reload() : change(session.editor!)
          }
        >
          {error === "BOT_STALE"
            ? t("重新加载", "Reload")
            : t("撤销更改", "Discard changes")}
        </button>
        <button type="submit" className="primary" disabled={pending}>
          {t("保存", "Save")}
        </button>
      </div>
    </form>
  );
}
