import FlowAgentCard from "../FlowAgentCard";
import BotAssistant from "../BotAssistant";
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
  const dirty = JSON.stringify(draft) !== JSON.stringify(session.editor);
  const invalidTeam = Object.entries(bindings).some(
    ([role, id]) =>
      !entries.some((b) => b.role === role && b.id === id && b.enabled),
  );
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
        if (pending || invalidTeam || !dirty) return;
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
        <FlowAgentCard {...{ draft, change, session, api, t }} />
        {Object.keys(bindings).map((role) => {
          const group = entries.filter((b) => b.role === role),
            builtin = group[0];
          const invalid = !group.some(
            (b) => b.id === bindings[role] && b.enabled,
          );
          return (
            <div key={role} className="space-y-3">
              <div className="row flex-wrap">
                <h2 className="capitalize">{role}</h2>
                <span className="hint mr-auto">
                  {group.length} {group.length === 1 ? "Bot" : "Bots"}
                </span>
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
                return (
                  <section
                    className="panel focus-within:border-muted"
                    key={b.id}
                  >
                    <div className="row flex-wrap text-xs border-b pb-3">
                      <span className="hint">
                        {b === builtin
                          ? t("内置", "Built-in")
                          : t("自定义", "Custom")}
                      </span>
                      {bindings[role] === b.id && b.enabled ? (
                        <span className="rounded-md px-2 py-1 text-good bg-good/10">
                          {t("默认成员", "Default member")}
                        </span>
                      ) : (
                        <button
                          className="btn"
                          type="button"
                          disabled={!b.enabled}
                          onClick={() =>
                            change({
                              ...draft,
                              bindings: { ...bindings, [role]: b.id },
                            })
                          }
                        >
                          {t("设为默认", "Set as default")}
                        </button>
                      )}
                      <span className="ml-auto hint">
                        {b.skills.length} Skills · {b.mcp.length} MCP
                      </span>
                    </div>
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
                    <BotAssistant
                      bot={b}
                      key={b.runtime}
                      owner={session.owner}
                      edit={(patch) => edit(b, patch)}
                      api={api}
                      t={t}
                    />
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
        {!error && !saved && !pending && (
          <span className={invalidTeam ? "text-bad text-xs" : "hint"}>
            {invalidTeam
              ? t("请重新选择默认成员", "Choose a valid team")
              : dirty
                ? t("有未保存的更改", "Unsaved changes")
                : t("已与当前账号同步", "Saved for this account")}
          </span>
        )}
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
        <button
          type="submit"
          className="primary"
          disabled={pending || invalidTeam || !dirty}
        >
          {t("保存", "Save")}
        </button>
      </div>
    </form>
  );
}
