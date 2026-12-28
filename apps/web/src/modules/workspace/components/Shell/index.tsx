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
  ArrowUpRight,
  PanelLeft,
  Search,
  Link2,
  CircleDot,
  Inbox,
  Bot,
  Settings,
  ChevronDown,
  X,
  ChevronsUpDown,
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
type Project = Exclude<Result<"projects">[number], string>;
import GitLabConnect from "../GitLabConnect";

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
  const error = actionError || sessionError;
  const { i18n, t: translate } = useTranslation();
  const en = i18n.language === "en";
  const { dark, setDark } = usePreferences();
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
    localStorage.theme = dark ? "dark" : "light";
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
  async function connect(
    provider?: Exclude<Account["provider"], "Local">,
    host?: string,
  ) {
    retryAs("connect");
    setBusy(true);
    setError("");
    try {
      if (provider) await sessionApi.connect({ provider, host });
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
      page.length === 20 ? pageNumber + 1 : undefined,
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
  async function disconnect() {
    retryAs("switch");
    setBusy(true);
    try {
      await sessionApi.disconnect();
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
  const deferredSearch = useDeferredValue(search);
  const theme = (
    <Button
      variant={account ? "ghost" : "outline"}
      aria-label={translate("theme")}
      onClick={() => setDark(!dark)}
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
          if (!account) void connect();
          else if (retryAction === "resolve") void resolve();
          else if (retryAction === "switch") void disconnect();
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

  if (!signedIn || !account)
    return (
      <main className="min-h-dvh bg-wash grid place-items-center p-4 pt-20">
        <div className="absolute top-7 right-7 row">
          {language}
          {theme}
        </div>
        <section className="panel w-full max-w-[466px] !p-6 sm:!p-8 shadow-sm -mt-7">
          <Brand />
          <h1 className="mt-6 mb-5">
            {t("连接代码平台", "Connect a code platform")}
          </h1>
          <p className="text-muted">
            {session?.demo
              ? t(
                  "演示模式 · 使用模拟账号、仓库和运行，不连接外部服务。",
                  "Demo · Simulated account, repositories and runs.",
                )
              : t(
                  "连接一个代码平台，查看分配给你的议题。Workhub 会检查服务器所在机器上的 CLI 登录状态。",
                  "Connect to see your issues. Workhub checks the CLI sign-in on this machine.",
                )}
          </p>
          {alert}
          {busy && <Skeleton kind="line" />}
          <button
            className="primary w-full min-h-11 !text-[15px] !px-4"
            disabled={busy}
            onClick={() => connect("GitHub")}
          >
            <ProviderLogo gh />
            {t("连接 GitHub", "Connect GitHub")}
            <ArrowRight className="ml-auto" />
          </button>
          <GitLabConnect
            hosts={hosts}
            {...{ busy, t, connect }}
            clear={() => setError("")}
          />
          <div className="border-t pt-5 text-muted text-[13px]">
            {t(
              "无需在此粘贴密码或访问令牌。",
              "No password or access token needed here.",
            )}
          </div>
          <details>
            <summary className="text-good text-[13px] flex items-center">
              {t("登录帮助", "Sign-in help")}
              <ArrowUpRight />
            </summary>
            <pre className="mt-3">
              gh auth login
              <br />
              glab auth login --hostname {hosts[0] || "gitlab.com"}
            </pre>
          </details>
          {error && !session && (
            <button className="btn" onClick={disconnect}>
              {t("解除旧绑定", "Disconnect previous account")}
            </button>
          )}
        </section>
      </main>
    );
  function warm(path: string) {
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
    ["board", t("议题", "Issues"), CircleDot],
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
      session: signedIn,
      api,
      t,
      language,
      disconnect,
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
            <div className="space-y-1">{nav.slice(0, 3).map(navButton)}</div>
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
              <ProviderLogo gh={gh} />
              {account.provider}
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
                        <span className="truncate">
                          {duplicateNames.has(short(p) ?? p) ? p : short(p)}
                        </span>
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
            {navButton(nav[3])}
            <button
              className="row border-t mt-1 pt-3 px-2 text-left"
              onClick={() => home("settings")}
            >
              <span
                aria-hidden="true"
                className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-full bg-tone text-xs uppercase"
              >
                {account.login.slice(0, 2)}
                {signedIn.avatarUrl && (
                  <img
                    key={signedIn.avatarUrl}
                    src={signedIn.avatarUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 size-full bg-tone object-cover"
                    onError={(event) => {
                      event.currentTarget.hidden = true;
                    }}
                  />
                )}
              </span>
              <span className="flex-1 truncate text-[13px] font-medium">
                @{account.login}
                <span className="block hint truncate">{account.host}</span>
              </span>
              <ChevronsUpDown />
            </button>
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
            {short(repo) ||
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
              if (search.includes("://")) resolve();
              else home("board", repo);
            }}
          >
            <Search />
            <input
              aria-label="Search or paste URL"
              ref={input}
              className="bg-transparent w-full border-0 shadow-none text-[13px] px-0 py-1.5"
              placeholder={t("搜索或粘贴链接…", "Search or paste link…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <kbd className="hidden md:block text-xs shrink-0 bg-line/60 rounded-md px-2 py-0.5">
              ⌘ K
            </kbd>
          </form>
          <button
            title={t("打开链接", "Open link")}
            onClick={() => (search ? resolve() : input.current?.focus())}
          >
            <Link2 />
          </button>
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
            {(view === "settings" || view === "attention") &&
            !number &&
            statesPending ? (
              <Skeleton kind="list" />
            ) : !number &&
              ((view === "board" &&
                !repo &&
                projectError &&
                !projects.length) ||
                ((view === "settings" || view === "attention") &&
                  stateError &&
                  !states.length)) ? null : (
              <Outlet />
            )}
          </WorkspaceContext>
        </div>
      </main>
    </div>
  );
}
