import { Skeleton } from "@/components/Skeleton";
import {
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useRouter,
  useSearch,
} from "@tanstack/react-router";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  type Go,
  type Workspace,
  queryFor,
  destination,
  viewPath,
  WorkspaceContext,
} from "@/contexts/Workspace.context";
import { useTranslation } from "react-i18next";
import type { Result } from "@/services/WorkhubApi.service";
import {
  currentOwner,
  workspaceApi,
  sessionApi,
  queries,
  sessionOptions,
  usePreferences,
  watchRuns,
} from "@/services/Workspace.service";
import { Button } from "@workhub/ui/button.tsx";
import {
  startTransition,
  useDeferredValue,
  useCallback,
  useState,
  useMemo,
  useEffect,
  useRef,
} from "react";
import {
  Route,
  Globe,
  Sun,
  Moon,
  ArrowRight,
  PanelLeft,
  Search,
  Link2,
  CircleDot,
  Inbox,
  Bot,
  Settings,
  FolderGit2,
  ChevronDown,
  X,
} from "lucide-react";
import { message } from "@/locales/workspace";
import {
  type T,
  type Account,
  attention,
  short,
  key,
} from "@/models/Workspace.model";
import ProviderLogo from "../ProviderLogo";
import ProjectIcon from "../ProjectIcon";
import LocalRepositories, { type Project } from "../LocalRepositories";
import AccountBar from "../AccountBar";
import SavedAccounts from "../SavedAccounts";
import ProviderConnect from "../ProviderConnect";

function Brand() {
  return (
    <div className="row font-semibold text-xl">
      <span className="bg-ink text-paper p-2 rounded-lg">
        <Route />
      </span>
      Workhub
    </div>
  );
}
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
  const [busy, setBusy] = useState(false),
    [resolving, resolveBusy] = useState(false),
    [retryAction, retryAs] = useState<
      "resolve" | "connect" | "switch" | "reload"
    >("reload"),
    [actionError, setError] = useState("");
  const retryTarget = useRef<{
    key?: string;
    provider?: Account["provider"];
    host?: string;
  }>({});
  const error = actionError || sessionError;
  const { i18n, t: translate } = useTranslation();
  const en = i18n.language === "en";
  const { dark, setTheme } = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const router = useRouter();
  const params = useParams({ strict: false });
  const searchParams = useSearch({ strict: false });
  const q = queryFor(location.pathname, searchParams, params.number);
  const [memory, remember] = useState<Workspace["board"]["memory"]>(null);
  const [show, setShow] = useState(innerWidth >= 900),
    [search, setSearch] = useState(""),
    [find, setFind] = useState(false),
    [filter, setFilter] = useState(""),
    [fold, setFold] = useState(false);
  const [refresh, reload] = useState(0);
  const warmTimer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => clearTimeout(warmTimer.current),
    [session, location.pathname],
  );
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
  };
  const home = (view = "", repo = "") =>
    go({ view, repo, issue: "", run: "", tab: "", start: "", from: "" });
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.lang = en ? "en" : "zh";

    localStorage.lang = en ? "en" : "zh";
  }, [dark, en]);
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
      if (e.key === "Escape" && innerWidth < 900) setShow(false);
    };
    window.addEventListener("popstate", pop);
    window.addEventListener("keydown", shortcut);
    return () => {
      width.removeEventListener("change", resize);
      window.removeEventListener("popstate", pop);
      window.removeEventListener("keydown", shortcut);
    };
  }, []);
  const fail = (error: Error) => setError(error.message);
  async function connect(provider?: Account["provider"], host?: string) {
    retryTarget.current = { provider, host };
    retryAs("connect");
    setBusy(true);
    setError("");
    try {
      if (provider === "Local") {
        if (!(await sessionApi.folder()).opened) return;
        home();
      } else if (provider) await sessionApi.connect({ provider, host });
      await refreshSession();
    } catch (e) {
      fail(e as Error);
    } finally {
      setBusy(false);
    }
  }
  const api = useMemo(() => workspaceApi(owner), [owner]);
  const projectQuery = useInfiniteQuery({
    queryKey: ["projects", owner],
    initialPageParam: 1,
    enabled: !!owner,
    queryFn: ({ pageParam, signal }) =>
      api.projects({ page: pageParam }, signal),
    getNextPageParam: (page, _pages, pageNumber) =>
      !local && page.length === 20 ? pageNumber + 1 : undefined,
  });
  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const item of projectQuery.data?.pages.flat() ?? []) {
      const project = typeof item === "string" ? { name: item } : item;
      map.set(project.name, project);
    }
    return map;
  }, [projectQuery.data]);
  const projects = useMemo(() => Array.from(projectMap.keys()), [projectMap]);
  const duplicateNames = useMemo(() => {
    const seen = new Set<string>(),
      duplicates = new Set<string>();
    for (const path of projects) {
      const name = short(path) ?? path;
      if (seen.has(name)) duplicates.add(name);
      seen.add(name);
    }
    return duplicates;
  }, [projects]);
  function projectLabel(path: string) {
    const name = short(path) ?? path;
    if (!duplicateNames.has(name)) return name;
    if (!local) return path;
    const parent = path.split("/").slice(1, -1).join("/");
    return parent ? name + " · " + parent : name;
  }
  const loading = projectQuery.isFetching;
  const more = projectQuery.hasNextPage;
  const projectError = projectQuery.error?.message;
  const { fetchNextPage } = projectQuery;
  const moreProjects = useCallback(() => {
    if (!loading && more) void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage, loading, more]);
  const observeProjectEnd = useCallback(
    (end: HTMLDivElement | null) => {
      if (!end) return;
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) moreProjects();
        },
        { root: end.parentElement, rootMargin: "0px 0px 96px" },
      );
      observer.observe(end);
      return () => observer.disconnect();
    },
    [moreProjects],
  );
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
  useEffect(() => {
    if (owner) return watchRuns();
  }, [owner]);
  async function resolve() {
    if (resolving) return;
    retryAs("resolve");
    resolveBusy(true);
    setError("");
    try {
      const target = await api.resolve({ url: search });
      go({
        from: repo || "*",
        repo: target.repo,
        issue: String(target.number || ""),
        all: target.number ? "" : "1",
        view: "",
        tab: "",
        run: "",
        start: "",
      });
      setSearch("");
    } catch (e) {
      fail(e as Error);
    } finally {
      resolveBusy(false);
    }
  }
  async function changeAccount(key?: string) {
    if (busy) return;
    setError("");
    if (innerWidth < 900) setShow(false);
    retryTarget.current = { key };
    retryAs("switch");
    setBusy(true);
    try {
      if (key) await sessionApi.switchAccount({ key, owner });
      else await sessionApi.disconnect();
      home();
      await queries.resetQueries({
        queryKey: sessionOptions.queryKey,
        exact: true,
      });
    } catch (e) {
      fail(e as Error);
    } finally {
      setBusy(false);
    }
  }
  const disconnect = () => changeAccount();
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
      <button
        className="btn"
        onClick={() => {
          setError("");
          if (retryAction === "switch")
            void changeAccount(retryTarget.current.key);
          else if (!account)
            void connect(
              retryTarget.current.provider,
              retryTarget.current.host,
            );
          else if (retryAction === "resolve") void resolve();
          else refreshWorkspace();
        }}
      >
        {translate("retry")}
      </button>
      {actionError && (
        <button aria-label="Close" onClick={() => setError("")}>
          <X />
        </button>
      )}
    </div>
  );

  if (!signedIn || !account) {
    const accounts = session?.accounts;
    const available = hosts.filter(
      (host) =>
        host !== "gitlab.com" &&
        !accounts?.some(
          (item) =>
            item.account.provider === "GitLab" && item.account.host === host,
        ),
    );
    return (
      <main className="min-h-dvh bg-wash flex flex-col px-4 pb-10">
        <div className="row justify-end py-5 sm:px-3">
          {language}
          {theme}
        </div>
        <section className="mx-auto my-auto w-full min-w-0 max-w-[420px] rounded-2xl border bg-paper p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between">
            <Brand />
            {session?.demo && (
              <span className="hint rounded-md bg-tone px-2 py-1">
                {t("演示模式", "Demo")}
              </span>
            )}
          </div>
          <h1>
            {accounts?.length
              ? t("选择工作区", "Choose a workspace")
              : t("打开工作区", "Open workspace")}
          </h1>
          {alert}
          {busy && <Skeleton kind="line" />}
          <SavedAccounts {...{ accounts, t, busy }} onSwitch={changeAccount} />
          {!!available.length && (
            <section className="space-y-2">
              <h3 className="hint px-2">
                {t("本机已登录", "Signed in locally")}
              </h3>
              {available.map((host) => (
                <button
                  key={host}
                  className="row w-full border rounded-xl p-3 hover:bg-tone"
                  disabled={busy}
                  onClick={() => connect("GitLab", host)}
                >
                  <ProviderLogo gh={false} />
                  <span className="truncate">{host}</span>
                  <ArrowRight className="ml-auto text-muted" />
                </button>
              ))}
            </section>
          )}
          <div className="space-y-2">
            {!!(accounts?.length || available.length) && (
              <h3 className="hint px-2">{t("其他方式", "More options")}</h3>
            )}
            <ProviderConnect
              {...{ hosts, busy, t, connect }}
              clear={() => setError("")}
            />
          </div>
          <details className="border-t pt-4 text-[13px] text-muted">
            <summary>{t("登录帮助", "Sign-in help")}</summary>
            <p className="mt-3">
              {session?.demo
                ? t(
                    "仅使用模拟账号、仓库和运行。",
                    "Accounts, repositories and runs are simulated.",
                  )
                : t(
                    "Workhub 使用本机 CLI 登录状态。可在终端执行以下命令。",
                    "Workhub uses your local CLI session. Run these commands in a terminal.",
                  )}
            </p>
            {!session?.demo && (
              <pre className="mt-3">
                gh auth login
                <br />
                glab auth login --hostname {hosts[0] || "gitlab.com"}
              </pre>
            )}
          </details>
          {error && !session && (
            <button className="btn" onClick={disconnect}>
              {t("解除旧绑定", "Disconnect previous account")}
            </button>
          )}
        </section>
        <div className="h-8 shrink-0" />
      </main>
    );
  }
  function warm(path: string) {
    if (local) return;
    clearTimeout(warmTimer.current);
    warmTimer.current = window.setTimeout(() => {
      if (owner === currentOwner())
        void router.preloadRoute({
          to: "/",
          search: { repo: path, all: q.has("all") ? "1" : undefined },
        });
    }, 120);
  }
  const gh = account.provider === "GitHub";
  const nav = [
    [
      "board",
      local ? t("本地仓库", "Local repositories") : t("议题", "Issues"),
      local ? FolderGit2 : CircleDot,
    ],
    ["attention", t("待处理", "Needs attention"), Inbox],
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
        void queries.invalidateQueries({ queryKey: ["list", owner] });
        refreshWorkspace();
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
      changed: refreshWorkspace,
      demo: signedIn.demo,
    },
  };
  const navButton = ([id, label, Icon]: (typeof nav)[number]) => (
    <button
      key={id}
      className={"nav " + (view === id ? "bg-tone font-medium" : "")}
      onPointerEnter={() => void router.preloadRoute({ to: viewPath(id) })}
      onFocus={() => void router.preloadRoute({ to: viewPath(id) })}
      onClick={() => home(id)}
    >
      <Icon />
      {label}
      {id === "attention" && !!todo.length && (
        <span className="ml-auto px-2 py-0.5 rounded-md bg-line/70 text-xs">
          {todo.length}
        </span>
      )}
    </button>
  );
  return (
    <div className="flex min-h-dvh">
      {show && (
        <>
          <button
            className="fixed inset-0 bg-black/30 z-20 min-[900px]:hidden"
            aria-label="Close"
            onClick={() => setShow(false)}
          />
          <aside className="bg-wash z-30 fixed min-[900px]:sticky top-0 h-dvh border-r w-[228px] shrink-0 flex flex-col px-3 py-4">
            <div className="pl-1 mb-7">
              <Brand />
            </div>
            <div className="hint ml-2.5 mb-2">
              {t("工作区", "Workspace")}
              {signedIn.demo ? " · Demo" : ""}
            </div>
            <div className="space-y-1">
              {nav.slice(0, local ? 1 : 3).map(navButton)}
            </div>
            <div className="row justify-between border-t mt-5 pt-4 px-2.5 mb-2 hint">
              {t("项目", "Projects")}
              <button
                aria-label="Search projects"
                onClick={() => {
                  setFind(!find);
                  setFilter("");
                }}
              >
                <Search />
              </button>
            </div>
            {find && (
              <input
                autoFocus
                placeholder={t("搜索项目", "Find project")}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}
            <button className="nav font-medium" onClick={() => setFold(!fold)}>
              <ChevronDown className={fold ? "-rotate-90" : ""} />
              {local ? <FolderGit2 /> : <ProviderLogo gh={gh} />}
              <span className="truncate">
                {local ? account.login : account.provider}
              </span>
            </button>
            <div className="overflow-y-auto grow">
              {!fold && (
                <>
                  {projects
                    .filter((p) =>
                      p.toLowerCase().includes(filter.toLowerCase()),
                    )
                    .map((p) => (
                      <button
                        title={p}
                        key={p}
                        className={
                          "nav !pl-7 mt-1.5 " + (repo === p ? "bg-tone" : "")
                        }
                        onFocus={() => warm(p)}
                        onMouseEnter={() => warm(p)}
                        onMouseLeave={() => clearTimeout(warmTimer.current)}
                        onBlur={() => clearTimeout(warmTimer.current)}
                        onClick={() => home("board", p)}
                      >
                        <ProjectIcon src={projectMap.get(p)?.icon} />
                        <span className="truncate">{projectLabel(p)}</span>
                      </button>
                    ))}
                  {projectQuery.isPending && loading && (
                    <Skeleton kind="sidebar" />
                  )}
                  {projectQuery.isFetchingNextPage && (
                    <Skeleton kind="project" />
                  )}
                  {more && !loading && !projectQuery.isError && (
                    <div
                      ref={observeProjectEnd}
                      aria-hidden="true"
                      className="h-px"
                    />
                  )}
                  {projectQuery.isFetchNextPageError && !loading && (
                    <button className="nav" onClick={moreProjects}>
                      {t("重试", "Retry")}
                    </button>
                  )}
                </>
              )}
            </div>
            <AccountBar
              session={signedIn}
              {...{ busy, t }}
              settings={view === "settings"}
              onSettings={() => home("settings")}
              onSwitch={changeAccount}
            />
          </aside>
        </>
      )}
      <main className="flex-1 min-w-0">
        <header className="h-14 row px-3 md:px-6 border-b">
          <button aria-label="Sidebar" onClick={() => setShow(!show)}>
            <PanelLeft />
          </button>
          <span className="border-l h-4 mx-1" />
          <button
            className="truncate text-[13px] font-medium"
            onClick={() =>
              home(
                "board",
                number && q.get("from") !== "*" ? q.get("from") || "" : "",
              )
            }
          >
            {(local ? projectLabel(repo) : short(repo)) ||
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
              else home("board", repo);
            }}
          >
            <Search />
            <input
              aria-label="Search or paste URL"
              ref={input}
              className="bg-transparent w-full border-0 shadow-none text-[13px] px-0 py-1.5"
              placeholder={
                local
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
          {(resolving ||
            busy ||
            (statesPending && view === "board" && !number)) && (
            <Skeleton kind="line" />
          )}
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
            {(activity || view === "attention") && !number && statesPending ? (
              <Skeleton kind="list" />
            ) : !number &&
              ((view === "board" &&
                !repo &&
                projectError &&
                !projects.length) ||
                ((activity || view === "attention") &&
                  stateError &&
                  !states.length)) ? null : local && view !== "settings" ? (
              projectError ? null : (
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
      </main>
    </div>
  );
}
