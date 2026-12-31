import "./studio.css";
import ProviderLogo from "../ProviderLogo";
import { Skeleton } from "@/components/Skeleton";
import {
  type Go,
  type Workspace,
  destination,
  queryFor,
  WorkspaceContext,
} from "@/contexts/Workspace.context";
import { message } from "@/locales/workspace";
import { type T, attention, key, short } from "@/models/Workspace.model";
import type { Result } from "@/services/WorkhubApi.service";
import {
  queries,
  sessionOptions,
  usePreferences,
  watchRuns,
  workspaceApi,
} from "@/services/Workspace.service";
import { useQuery } from "@tanstack/react-query";
import {
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { Button } from "@/components/ui/Button";
import {
  CircleUserRound,
  Bot,
  Brain,
  Library,
  GitBranch,
  CircleDot,
  FolderGit2,
  LayoutGrid,
  MonitorPlay,
  Globe,
  Inbox,
  Link2,
  LoaderCircle,
  Moon,
  PanelLeft,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import {
  startTransition,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import LocalRepositories from "../LocalRepositories";

import { useProjects } from "../../hooks/projects.hook";
import { useWorkspaceActions } from "../../hooks/workspaceActions.hook";
import { WorkspaceLogin } from "./WorkspaceLogin";
import { WorkspaceSidebar } from "./WorkspaceSidebar";
export default function App() {
  const { data, error, isPending, refetch } = useQuery(sessionOptions);
  const session = data?.session;
  const owner = session && "owner" in session ? session.owner : undefined;
  useEffect(() => {
    // Session data stays mounted while account-specific caches are retired.
    queries.removeQueries({
      predicate: (query) =>
        query.queryKey[0] !== "session" && query.queryKey[1] !== owner,
    });
  }, [owner]);
  if (isPending) return <Skeleton kind="shell" />;
  return (
    <Shell
      key={owner ?? "guest"}
      session={session}
      sessionError={error?.message ?? data?.error}
      refreshSession={() => refetch({ throwOnError: true })}
    />
  );
}

function Shell({
  session,
  sessionError,
  refreshSession,
}: {
  session?: Result<"session">;
  sessionError?: string;
  refreshSession: () => Promise<unknown>;
}) {
  const { i18n, t: translate } = useTranslation();
  const en = i18n.language === "en";
  const { dark, setTheme } = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const searchParams = useSearch({ strict: false });
  const q = queryFor(location.pathname, searchParams, params.number);
  const [memory, remember] = useState<Workspace["board"]["memory"]>(null);
  const [show, setShow] = useState(innerWidth >= 900),
    [search, setSearch] = useState("");
  const [refresh, reload] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const t: T = (c, e) => (en ? e : c);
  const signedIn = session && "account" in session ? session : undefined;
  const hosts = session && "gitlabHosts" in session ? session.gitlabHosts : [];
  const account = signedIn?.account,
    owner = signedIn?.owner,
    repo = q.get("repo") || "",
    number = Number(q.get("issue")),
    view = q.get("view") || "board";
  const local = account?.provider === "Local";
  const compact =
    (!!number && ["map", "acceptance"].includes(q.get("tab") || "")) ||
    (!local && !number && view === "board" && !!repo && !q.has("list"));
  const [expanded, setExpanded] = useState(false);
  const studio =
    !local &&
    (number
      ? ["map", "acceptance"].includes(q.get("tab") || "")
      : view === "board" && q.get("list") !== "1");
  const sidebarOpen = compact ? expanded : show;
  function toggleSidebar() {
    if (compact || (studio && innerWidth >= 1181 && show))
      setExpanded(!expanded);
    else setShow(!show);
  }
  const [actionError, setError] = useState("");
  const go: Go = (data, replace = false) => {
    const p = new URLSearchParams(q);
    for (const [k, v] of Object.entries(data)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    startTransition(() => {
      void navigate({ ...destination(p), replace });
    });
    setError("");
    if (innerWidth < 900) setShow(false);
    setExpanded(false);
  };
  const home = (view = "", repo = "") =>
    go({ view, repo, issue: "", run: "", tab: "", start: "", from: "" });
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "zh";

    localStorage.lang = en ? "en" : "zh";
  }, [en]);
  useEffect(() => {
    const width = matchMedia("(min-width: 900px)");
    const resize = () => setShow(width.matches);
    width.addEventListener("change", resize);
    const pop = () => {
      setError("");
    };
    const shortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        input.current?.focus();
      }
      if (e.key === "Escape") {
        setExpanded(false);
        if (innerWidth < 900) setShow(false);
      }
    };
    window.addEventListener("popstate", pop);
    window.addEventListener("keydown", shortcut);
    return () => {
      width.removeEventListener("change", resize);
      window.removeEventListener("popstate", pop);
      window.removeEventListener("keydown", shortcut);
    };
  }, []);
  const api = useMemo(() => workspaceApi(owner), [owner]);
  const projectList = useProjects(api, owner, local);
  const {
    projectQuery,
    projectMap,
    projects,
    projectLabel,
    loading,
    more,
    projectError,
    moreProjects,
  } = projectList;
  function refreshWorkspace() {
    void queries.invalidateQueries({ queryKey: ["states", owner] });
    void projectQuery.refetch();
    reload((x) => x + 1);
  }
  const {
    data: states = [],
    error: stateError,
    isPending: statesPending,
    refetch: retryStates,
  } = useQuery({
    queryKey: ["states", owner],
    enabled: !!owner,
    queryFn: ({ signal }) => api.states(signal),
    refetchInterval: 15000,
  });
  const [disconnected, setDisconnected] = useState(false);
  useEffect(() => {
    if (owner) return watchRuns(setDisconnected);
  }, [owner]);
  const {
    busy,
    resolving,
    connect,
    changeAccount,
    disconnect,
    resolve,
    retry,
  } = useWorkspaceActions({
    api,
    owner,
    repo,
    search,
    setSearch,
    setError,
    setShow,
    refreshSession,
    home,
    go,
    refreshWorkspace,
  });
  const error = actionError || sessionError;
  const deferredSearch = useDeferredValue(search);
  const theme = (
    <Button
      variant={account ? "ghost" : "outline"}
      aria-label={translate("theme")}
      onClick={() => setTheme(dark ? "light" : "dark")}
    >
      {dark ? <Moon /> : <Sun />}
      {!account && (dark ? t("深色", "Dark") : t("浅色", "Light"))}
    </Button>
  );
  const language = (
    <Button
      variant="outline"
      onClick={() => void i18n.changeLanguage(en ? "zh" : "en")}
    >
      <Globe />
      {translate("language")}
    </Button>
  );
  const alert = error && (
    <div
      role="alert"
      className="row text-bad bg-bad/5 p-3 rounded-lg flex-wrap"
    >
      {message(error, t)}
      <button className="btn" onClick={retry}>
        {translate("retry")}
      </button>
      {actionError && (
        <button aria-label="Close" onClick={() => setError("")}>
          <X />
        </button>
      )}
    </div>
  );

  if (!signedIn || !account)
    return (
      <WorkspaceLogin
        {...{
          session,
          hosts,
          language,
          theme,
          t,
          busy,
          changeAccount,
          connect,
          alert,
          error,
          disconnect,
        }}
        clear={() => setError("")}
      />
    );
  const nav = [
    [
      "board",
      local ? t("本地仓库", "Local repositories") : t("议题", "Issues"),
      local ? FolderGit2 : CircleDot,
    ],
    ["factory", t("工厂总览", "Project overview"), LayoutGrid],
    ["live", t("实时工作台", "Live Workspace"), MonitorPlay],
    ["attention", t("需要你", "Needs You"), Inbox],
    ["bots", "Bots", Bot],
    ["settings", t("设置", "Settings"), Settings],
  ] as const;
  const latest = [
    ...new Map(
      states
        .slice()
        .reverse()
        .map((s) => [key(s), s]),
    ).values(),
  ].reverse();
  const todo = latest.filter(attention);
  const activity = view === "settings" && q.get("tab") === "activity";
  const needsStates =
    activity || ["attention", "factory", "live"].includes(view);
  const context: Workspace = {
    board: {
      t,
      api,
      q,
      go,
      projects,
      loading,
      more,
      latest,
      todo,
      refresh,
      search: deferredSearch,
      account,
      memory,
      remember,
      moreProjects,
      reload: () => {
        if (view !== "attention") {
          void queries.invalidateQueries({
            queryKey: repo ? ["list", owner, { repo }] : ["list", owner],
          });
          if (!repo) void projectQuery.refetch();
        } else {
          void queries.invalidateQueries({
            queryKey: ["issue", owner],
            refetchType: "none",
          });
        }
        void queries.invalidateQueries({ queryKey: ["states", owner] });
        reload((value) => value + 1);
      },
    },
    preferences: {
      activity,
      session: signedIn,
      api,
      t,

      states,
      go,
      update: (next) => {
        const active = queries.getQueryData(sessionOptions.queryKey)?.session;
        if (
          active &&
          "owner" in active &&
          active.owner === next.owner &&
          active.editor?.revision === signedIn.editor?.revision
        )
          queries.setQueryData(sessionOptions.queryKey, { session: next });
      },
    },
    detail: {
      t,
      api,
      repo,
      number,
      q,
      go,
      owner: signedIn.owner,
      changed: () =>
        void queries.invalidateQueries({ queryKey: ["states", owner] }),
      demo: signedIn.demo,
    },
  };
  return (
    <div
      className="flex min-h-dvh"
      data-studio={studio}
      data-expanded={expanded}
    >
      <WorkspaceSidebar
        {...{
          signedIn,
          t,
          view,
          repo,
          show: sidebarOpen,
          busy,
          home,
          changeAccount,
          projectList,
          nav,
        }}
        all={q.has("all")}
        attentionCount={statesPending ? undefined : todo.length}
        close={() => {
          setShow(false);
          setExpanded(false);
        }}
      />
      {!sidebarOpen && !local && (
        <nav
          aria-label="Workhub"
          className="sticky top-0 h-dvh hidden min-[900px]:flex flex-col gap-3 p-2 bg-wash border-r"
        >
          {(
            [
              [Bot, "Bots", () => home("bots")],
              [LayoutGrid, t("议题", "Issues"), () => home("board", repo)],
              [
                Brain,
                "Brains",
                () =>
                  go({
                    view: "settings",
                    tab: "brains",
                    issue: "",
                    run: "",
                    start: "",
                    from: "",
                  }),
              ],
              [
                Library,
                "Skills",
                () =>
                  go({
                    view: "bots",
                    tab: "skills",
                    issue: "",
                    run: "",
                    start: "",
                    from: "",
                  }),
              ],
              [GitBranch, t("仓库", "Repositories"), toggleSidebar],
            ] as const
          ).map(([Icon, label, action]) => (
            <button
              key={label}
              title={label}
              aria-label={label}
              className={
                "rounded-lg p-3 " +
                (Icon === LayoutGrid && view === "board"
                  ? "bg-tone"
                  : "text-muted")
              }
              onClick={action}
            >
              <Icon className="size-5" />
            </button>
          ))}
          <button
            title={t("设置", "Settings")}
            className="mt-auto p-3"
            onClick={() => home("settings")}
          >
            <Settings />
          </button>
          {studio && (
            <button title={account?.login} onClick={toggleSidebar}>
              <CircleUserRound />
            </button>
          )}
        </nav>
      )}
      <main className="flex-1 min-w-0">
        <header className="h-14 row px-3 md:px-6 border-b">
          <button aria-label="Sidebar" onClick={toggleSidebar}>
            <PanelLeft />
            {studio && (
              <svg
                className="studio-logo"
                viewBox="0 0 32 32"
                aria-hidden="true"
              >
                <circle cx="16" cy="16" r="15" fill="currentColor" />
                <path
                  d="M15 8l3 5m2-8 3 5"
                  stroke="var(--wash)"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </svg>
            )}
          </button>
          {(!sidebarOpen || studio) && (
            <b className="hidden md:block text-lg">Workhub</b>
          )}
          <span className="border-l h-4 mx-1" />
          <button
            className="studio-project truncate text-[13px] font-medium"
            data-empty={!repo}
            onClick={
              compact
                ? toggleSidebar
                : () =>
                    home(
                      "board",
                      number && q.get("from") !== "*"
                        ? q.get("from") || ""
                        : "",
                    )
            }
          >
            {studio && repo && (
              <ProviderLogo gh={account?.provider === "GitHub"} />
            )}
            {(studio && repo
              ? repo
              : local
                ? projectLabel(repo)
                : compact
                  ? repo
                  : short(repo)) ||
              nav.find((n) => n[0] === view && view !== "board")?.[1] ||
              t("所有项目", "All projects")}
          </button>
          {number > 0 && (
            <span className="hint whitespace-nowrap">/　#{number}</span>
          )}
          <form
            className="ml-auto row rounded-lg bg-wash px-2 border w-[40%] max-w-[262px] text-muted"
            onSubmit={(e) => {
              e.preventDefault();
              if (!local && search.includes("://")) resolve();
              else if (
                !["factory", "live", "attention"].includes(view) ||
                number
              )
                home("board", repo);
            }}
          >
            {resolving ? (
              <LoaderCircle className="motion-safe:animate-spin" />
            ) : (
              <Search />
            )}
            <input
              aria-label="Search or paste URL"
              ref={input}
              className="bg-transparent w-full border-0 shadow-none text-[13px] px-0 py-1.5"
              placeholder={
                studio
                  ? t("搜索", "Search")
                  : local
                    ? t("搜索仓库", "Search repositories")
                    : t("搜索或粘贴链接…", "Search or paste link…")
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <kbd className="hidden md:block text-xs shrink-0 bg-line/60 rounded-md px-2 py-0.5">
              ⌘ K
            </kbd>
          </form>
          {!local && (
            <button
              title={t("打开链接", "Open link")}
              onClick={() => (search ? resolve() : input.current?.focus())}
            >
              <Link2 />
            </button>
          )}
          {theme}
        </header>
        <div className="p-4 md:px-6 md:py-5 space-y-4 [overflow-wrap:anywhere]">
          {alert}

          {projectError && (
            <div role="alert" className="panel text-bad">
              {t("无法加载项目", "Projects unavailable")} ·{" "}
              {message(projectError, t)}{" "}
              <button
                className="btn"
                onClick={() =>
                  void (projectQuery.isFetchNextPageError
                    ? projectQuery.fetchNextPage()
                    : projectQuery.refetch())
                }
              >
                {translate("retry")}
              </button>
            </div>
          )}
          {needsStates && !number && disconnected && !stateError && (
            <p role="status" className="text-warn">
              {t(
                "实时连接中断，正在重连。运行状态仍会定时刷新。",
                "Live updates disconnected. Reconnecting while periodic refresh continues.",
              )}
            </p>
          )}
          {stateError && (
            <div role="alert" className="panel text-bad">
              {t("无法刷新运行状态", "Run status unavailable")} ·{" "}
              {message(stateError.message, t)}{" "}
              <button className="btn" onClick={() => void retryStates()}>
                {translate("retry")}
              </button>
            </div>
          )}
          <WorkspaceContext value={context} key={signedIn.owner}>
            {needsStates && !number && statesPending ? (
              <Skeleton kind="list" />
            ) : !number &&
              ((view === "board" &&
                !repo &&
                projectError &&
                !projects.length) ||
                (needsStates && stateError && !states.length)) ? null : local &&
              view !== "settings" ? (
              projectError && !projects.length ? null : (
                <LocalRepositories
                  items={Array.from(projectMap.values())}
                  projectLabel={projectLabel}
                  {...{ repo, t, loading }}
                  open={(path) => home("board", path)}
                  search={deferredSearch}
                  refresh={refreshWorkspace}
                />
              )
            ) : (
              <Outlet />
            )}
          </WorkspaceContext>
        </div>
        {studio && (
          <div className="studio-status">
            {account?.provider} ·{" "}
            {signedIn.demo ? t("模拟演示", "Demo") : account?.login}{" "}
            {number > 0 && <span> · #{number}</span>}
          </div>
        )}
      </main>
    </div>
  );
}
