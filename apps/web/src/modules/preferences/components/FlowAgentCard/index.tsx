import TeamBindings, { SkillTags } from "../TeamBindings";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Network, ArrowUpRight } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { Api, Session, T } from "@/models/Workspace.model";
import type { Editor } from "../BotEditor";
import { Skeleton } from "@/components/Skeleton";

const RECOMMENDED = [
  "principle-attack-the-premise",
  "principle-sequence-verifiable-units",
  "principle-guard-the-context-window",
  "principle-prove-it-works",
].map((name) => "pstack:" + name);

export default function FlowAgentCard({
  draft,
  change,
  session,
  api,
  t,
}: {
  draft: Editor;
  change: (next: Editor) => void;
  session: Session;
  api: Api;
  t: T;
}) {
  const [open, expand] = useState(false);
  const [query, search] = useState("");
  const { coordinator } = draft;
  const runtime = session.flowRuntime === "claude" ? "claude" : "codex";
  const catalog = useQuery({
    queryKey: ["extensions", session.owner, runtime],
    queryFn: ({ signal }) => api.extensions(runtime, signal),
    enabled: open,
    staleTime: 30000,
    gcTime: 0,
  });
  if (!coordinator) return <TeamBindings {...{ draft, change, t }} />;
  const { skills, instructions } = coordinator;
  const select = (next: string[]) =>
    change({ ...draft, coordinator: { instructions, skills: next } });
  const choices = catalog.data?.skills.filter(
    (s) =>
      s.id.startsWith("pstack:") &&
      (s.name + " " + s.description)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const recommended = [...new Set([...skills, ...RECOMMENDED])];
  return (
    <div className="panel space-y-4 border-line bg-gradient-to-b from-orange-500/5 to-wash">
      <div className="row flex-wrap">
        <div className="rounded-xl bg-orange-500/10 p-3 text-warn">
          <Network />
        </div>
        <div className="mr-auto">
          <h2>FlowAgent</h2>
          <p className="hint">
            {t(
              "自动组队 · 按任务选择可用 Bot 并核对验收证据",
              "Automatic team formation · Selects available bots and checks evidence",
            )}
          </p>
        </div>
        <Link className="btn max-w-full" to="/settings">
          <span className="truncate">
            {session.flowRuntime === "codex" || !session.flowRuntime
              ? "Codex"
              : session.flowRuntime === "claude"
                ? "Claude Code"
                : session.flowRuntime === "agy"
                  ? "AGY"
                  : session.flowRuntime}
          </span>
          <ArrowUpRight />
        </Link>
      </div>
      <label className="hint block">
        {t("调度指令", "Coordination instructions")}
        <textarea
          className="block mt-2 w-full text-sm text-ink [field-sizing:content] min-h-16 max-h-56"
          aria-label="FlowAgent instructions"
          rows={2}
          maxLength={1000}
          placeholder={t(
            "例如，先复现问题，修复后由独立成员复核。",
            "Reproduce first and request independent review after the fix.",
          )}
          value={instructions}
          onChange={(e) =>
            change({
              ...draft,
              coordinator: { skills, instructions: e.target.value },
            })
          }
        />
      </label>
      <details
        onToggle={(e) => expand(e.currentTarget.open)}
        className="border-t pt-3"
      >
        <summary className="cursor-pointer text-sm font-semibold">
          pstack Skills · {skills.length}/12
        </summary>
        <p className="hint my-3">
          {t(
            "仅用于调度决策，不增加工具权限。云端模型会收到选中的指令。",
            "Guidance only. No extra tool access. Cloud coordinators receive the selected instructions.",
          )}
        </p>
        <div className="row flex-wrap mb-3">
          {skills.map((id) => (
            <button
              type="button"
              className="btn max-w-full"
              key={id}
              onClick={() => select(skills.filter((s) => s !== id))}
            >
              <span className="truncate">{id.slice(7)}</span> ×
            </button>
          ))}
        </div>
        <div className="row flex-wrap">
          <input
            className="flex-1 min-w-0"
            placeholder={t("搜索调度技能", "Search coordination skills")}
            aria-label="FlowAgent skill search"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <button
            type="button"
            className="btn"
            disabled={
              !catalog.data ||
              recommended.length > 12 ||
              recommended.length === skills.length ||
              !RECOMMENDED.every((id) =>
                catalog.data?.skills.some((s) => s.id === id && !s.reason),
              )
            }
            onClick={() => select(recommended)}
          >
            {t("加入推荐技能", "Add recommended skills")}
          </button>
        </div>
        {catalog.isError ? (
          <button
            type="button"
            className="btn"
            onClick={() => void catalog.refetch()}
          >
            {t("加载失败，重试", "Retry loading")}
          </button>
        ) : !choices ? (
          <Skeleton kind="line" />
        ) : !choices.length ? (
          <p className="hint">{t("无匹配技能", "No matching skills")}</p>
        ) : (
          <div className="mt-2 max-h-64 overflow-auto divide-y">
            {choices.map((s) => {
              const selected = skills.includes(s.id);
              return (
                <label
                  key={s.id}
                  className="flex gap-2 py-2 text-sm [overflow-wrap:anywhere]"
                >
                  <input
                    type="checkbox"
                    aria-label={"FlowAgent " + s.name}
                    checked={selected}
                    disabled={!selected && (!!s.reason || skills.length >= 12)}
                    onChange={() =>
                      select(
                        selected
                          ? skills.filter((id) => id !== s.id)
                          : [...skills, s.id],
                      )
                    }
                  />
                  <span>
                    {s.name}
                    <span className="block hint">{s.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </details>
      {!open && skills.length > 0 && <SkillTags skills={skills} t={t} />}
      <div>
        <h3 className="text-sm font-semibold">
          {t("默认团队", "Default team")}
        </h3>
        <div className="hint mt-1">
          {t(
            "选择各角色的默认成员。点击箭头编辑成员，保存后对新运行生效。",
            "Choose a member for each role. Use the arrow to edit. Changes apply to new runs after saving.",
          )}
        </div>
        <TeamBindings {...{ draft, change, t }} />
      </div>
    </div>
  );
}
