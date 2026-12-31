import { ArrowDownRight, CodeXml, ScanSearch, ShieldCheck } from "lucide-react";
import type { T } from "@/models/Workspace.model";
import type { Editor } from "../BotEditor";

export function SkillTags({ skills, t }: { skills: string[]; t: T }) {
  const labels: Record<string, string> = {
    "principle-attack-the-premise": t("检验假设", "Check assumptions"),
    "principle-sequence-verifiable-units": t("拆分任务", "Verifiable steps"),
    "principle-guard-the-context-window": t("控制上下文", "Context budget"),
    "principle-prove-it-works": t("核查证据", "Verify results"),
    "principle-fix-root-causes": t("定位根因", "Root cause"),
    "principle-test-behavior-not-implementation": t(
      "行为测试",
      "Behavior tests",
    ),
    "blast-radius": t("影响范围", "Impact analysis"),
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {skills.map((id) => {
        const label = id.startsWith("pstack:")
          ? labels[id.slice(7)]
          : undefined;
        return (
          <span
            key={id}
            title={id}
            className="rounded-md bg-tone px-2 py-1 text-[11px] text-muted [overflow-wrap:anywhere]"
          >
            {label || id.replace(/^pstack:/, "")}
          </span>
        );
      })}
    </div>
  );
}

export default function TeamBindings({
  draft,
  change,
  t,
}: {
  draft: Editor;
  change: (next: Editor) => void;
  t: T;
}) {
  const { entries, bindings } = draft;
  const roles = [
    {
      role: "research",
      name: "Research",
      purpose: t("调查与复现", "Investigate"),
      Icon: ScanSearch,
      tint: "bg-sky-500/10 text-info",
    },
    {
      role: "fix",
      name: "Fix",
      purpose: t("实现与修复", "Implement"),
      Icon: CodeXml,
      tint: "bg-orange-500/10 text-warn",
    },
    {
      role: "review",
      name: "Review",
      purpose: t("独立复核", "Verify"),
      Icon: ShieldCheck,
      tint: "bg-violet-500/10 text-violet-500",
    },
  ];
  return (
    <div className="relative grid gap-3 md:grid-cols-3 md:pt-5">
      <div
        aria-hidden="true"
        className="hidden md:block absolute top-0 left-1/2 w-px h-5 bg-line"
      />
      <div
        aria-hidden="true"
        className="hidden md:block absolute top-2 left-[16%] right-[16%] h-3 rounded-t-lg border-x border-t"
      />
      {roles.map(({ role, name, purpose, Icon, tint }) => {
        const group = entries.filter((b) => b.role === role && b.enabled);
        const selected = group.find((b) => b.id === bindings[role]);
        const target = selected ?? group[0];
        return (
          <div
            key={role}
            className="rounded-xl border bg-paper p-3.5 min-w-0 flex flex-col gap-3 shadow-xs focus-within:border-muted"
          >
            <div className="row">
              <span className={"rounded-lg p-2 " + tint}>
                <Icon className="size-4" />
              </span>
              <div>
                <b className="text-sm">{name}</b>
                <div className="hint">{purpose}</div>
              </div>
              <button
                type="button"
                className="ml-auto p-2 rounded-lg hover:bg-tone"
                disabled={!target}
                aria-label={t("编辑成员", "Edit member") + " " + name}
                onClick={() => {
                  if (!target) return;
                  const field = document.getElementById(target.id);
                  field?.scrollIntoView({ block: "center" });
                  field?.focus({ preventScroll: true });
                }}
              >
                <ArrowDownRight />
              </button>
            </div>
            <select
              aria-label={role + " default"}
              className="w-full text-sm truncate"
              value={bindings[role]}
              onChange={(e) =>
                change({
                  ...draft,
                  bindings: { ...bindings, [role]: e.target.value },
                })
              }
            >
              {!selected && (
                <option disabled value={bindings[role]}>
                  {t("绑定失效", "Unavailable")}
                </option>
              )}
              {group.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name || name + " Bot"}
                  {group.length > 1 ? " · " + b.id.slice(0, 10) : ""}
                </option>
              ))}
            </select>
            {selected && (
              <>
                <div className="row flex-wrap hint">
                  <span>
                    {selected.runtime === "claude" ? "Claude Code" : "Codex"}
                  </span>
                  <span>·</span>
                  <span>
                    {role === "fix"
                      ? t("隔离写入", "Isolated writes")
                      : t("只读", "Read only")}
                  </span>
                  <span className="ml-auto">
                    {selected.skills.length} Skills
                  </span>
                </div>
                {selected.skills.length > 0 && (
                  <SkillTags skills={selected.skills} t={t} />
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
