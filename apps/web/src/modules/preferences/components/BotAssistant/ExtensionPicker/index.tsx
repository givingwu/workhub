import { Skeleton } from "@/components/Skeleton";
import type { Api, T } from "@/models/Workspace.model";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import type { Editor } from "../../BotEditor";
type Bot = Editor["entries"][number];
export type Field = "skills" | "mcp";
export function ExtensionPicker({
  bot,
  edit,
  api,
  t,
  owner,
  cancel,
}: {
  bot: Bot;
  edit: (patch: Partial<Bot>) => void;
  api: Api;
  t: T;
  owner: string;
  cancel: () => void;
}) {
  const { skills, mcp } = bot;
  const runtime = bot.runtime === "claude" ? "claude" : "codex";
  const [open, expand] = useState(false),
    [search, filter] = useState("");
  const catalog = useQuery({
    queryKey: ["extensions", owner, runtime],
    queryFn: ({ signal }) => api.extensions(runtime, signal),
    enabled: open,
    staleTime: 30000,
    gcTime: 0,
  });
  const matches = (...values: string[]) =>
    values.join(" ").toLowerCase().includes(search.trim().toLowerCase());
  const reason = (code: string) =>
    ({
      invalid: t("文件无法安全读取或格式无效", "Invalid or unreadable file"),
      sensitive: t("可能含敏感信息", "Potential sensitive data"),
      untrusted: t(
        "未配置可信工具清单，不启动服务",
        "No trusted tool list. Server not started.",
      ),
      disabled: t("已禁用", "Disabled"),
      empty: t("没有允许的工具", "No allowed tools"),
    })[code] ?? code;
  const toolId = (id: string, tool: string) =>
    id === "workhub" ? tool : id + ":" + tool;
  const items =
    catalog.data?.skills.filter((s) =>
      matches(s.name, s.source, s.description),
    ) ?? [];
  const servers =
    catalog.data?.servers.filter((s) =>
      matches(s.name, s.description, s.source, ...s.tools),
    ) ?? [];
  const missing = (field: Field) =>
    bot[field].filter((id) =>
      field === "skills"
        ? !catalog.data?.skills.some((s) => s.id === id && !s.reason)
        : !catalog.data?.servers.some(
            (s) =>
              !s.reason && s.tools.some((tool) => toolId(s.id, tool) === id),
          ),
    );
  function toggle(field: Field, id: string, label: string, disabled = false) {
    const active = bot[field].includes(id);
    return (
      <label key={id} className="flex gap-2 items-start break-all text-sm">
        <input
          className="mt-1 shrink-0"
          type="checkbox"
          aria-label={label}
          checked={active}
          disabled={!active && disabled}
          onChange={() =>
            edit({
              [field]: active
                ? bot[field].filter((i) => i !== id)
                : [...bot[field], id],
            })
          }
        />
        {label}
      </label>
    );
  }
  return (
    <details
      className="border-t pt-3 text-[13px]"
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary className="text-muted hover:text-ink">
        {t("高级设置", "Advanced settings")} · {skills.length} Skills ·{" "}
        {mcp.length} MCP
      </summary>
      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-muted">
            {t(
              "只读取本机目录。勾选并保存后对新运行生效，工具权限由 Runner 校验。",
              "Discovery grants no access. Save selections for future runs. Runner enforces permissions.",
            )}
          </p>
          <div className="flex gap-2">
            <input
              type="search"
              className="flex-1 min-w-0"
              aria-label={t("搜索能力", "Search capabilities")}
              placeholder={t(
                "搜索 Skills、服务或工具",
                "Search skills, servers or tools",
              )}
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
            <button
              type="button"
              className="btn"
              disabled={catalog.isFetching}
              onClick={() => {
                cancel();
                void catalog.refetch();
              }}
            >
              <RefreshCw />
              {t("刷新", "Refresh")}
            </button>
          </div>
          {catalog.isFetching ? (
            <Skeleton kind="line" />
          ) : catalog.isError ? (
            <div role="alert">
              {t(
                "读取失败，请检查全局配置后刷新。",
                "Check global configuration and refresh.",
              )}
            </div>
          ) : (
            catalog.data && (
              <>
                {(["skills", "mcp"] as const).map((field) =>
                  missing(field).map((id) => (
                    <div key={id} className="text-bad">
                      {toggle(field, id, id)}
                      {["regression", "evidence"].includes(id)
                        ? t(
                            "旧版指令，可取消。",
                            "Legacy instruction. Uncheck to remove.",
                          )
                        : t(
                            "当前运行环境不可用，请取消或切回。",
                            "Unavailable. Deselect or switch back.",
                          )}
                    </div>
                  )),
                )}
                <div className="grid lg:grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <h3 className="mb-2">Skills · {items.length}</h3>
                    <div className="border rounded-lg divide-y max-h-72 overflow-auto">
                      {items.map((s) => (
                        <div
                          className="p-3 space-y-1 [overflow-wrap:anywhere]"
                          key={s.id}
                        >
                          {toggle("skills", s.id, s.name, !!s.reason)}
                          <p className="text-muted">{s.source}</p>
                          <p
                            className={s.reason ? "text-bad" : "line-clamp-2"}
                            title={s.description}
                          >
                            {reason(s.reason) || s.description}
                          </p>
                        </div>
                      ))}
                      {!items.length && (
                        <p className="p-3 text-muted">
                          {t("未找到 Skill", "No matching skills")}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <h3 className="mb-2">MCP · {servers.length}</h3>
                    <div className="border rounded-lg divide-y max-h-72 overflow-auto">
                      {servers.map((s) => (
                        <details
                          className="p-3 space-y-2 [overflow-wrap:anywhere]"
                          key={s.id}
                          open={!s.reason || !!search}
                        >
                          <summary>
                            {s.name} · {s.source}
                            {!!s.reason && (
                              <span className="block text-muted">
                                {reason(s.reason)}
                              </span>
                            )}
                          </summary>
                          {s.description && <p>{s.description}</p>}
                          {s.tools.map((tool) =>
                            toggle(
                              "mcp",
                              toolId(s.id, tool),
                              s.name + "." + tool,
                              !!s.reason,
                            ),
                          )}
                        </details>
                      ))}
                      {!servers.length && (
                        <p className="p-3 text-muted">
                          {t("未找到服务", "No matching servers")}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )
          )}
        </div>
      )}
    </details>
  );
}
