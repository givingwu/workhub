import { Skeleton } from "@/components/Skeleton";
import { viewPath } from "@/contexts/Workspace.context";
import { type Account, type T } from "@/models/Workspace.model";
import type { Result } from "@/services/WorkhubApi.service";
import { currentOwner } from "@/services/Workspace.service";
import { useLocation, useRouter } from "@tanstack/react-router";
import { Bot, ChevronDown, FolderGit2, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import AccountBar from "../../AccountBar";
import ProjectIcon from "../../ProjectIcon";
import ProviderLogo from "../../ProviderLogo";

import type { useProjects } from "../../../hooks/projects.hook";
import { Brand } from "../Brand";
type Props = {
  signedIn: Extract<Result<"session">, { account: Account }>;
  t: T;
  view: string;
  repo: string;
  show: boolean;
  busy: boolean;
  all: boolean;
  home: (view?: string, repo?: string) => void;
  changeAccount: (key?: string) => Promise<void>;
  close: () => void;
  projectList: ReturnType<typeof useProjects>;
  attentionCount: number | undefined;
  nav: readonly (readonly [string, string, typeof Bot])[];
};
export function WorkspaceSidebar({
  signedIn,
  t,
  view,
  repo,
  show,
  busy,
  all,
  home,
  changeAccount,
  close,
  projectList,
  attentionCount,
  nav,
}: Props) {
  const { account, owner } = signedIn;
  const local = account.provider === "Local";
  const router = useRouter();
  const location = useLocation();
  const {
    projects,
    projectQuery,
    projectLabel,
    projectMap,
    more,
    loading,
    moreProjects,
    observeProjectEnd,
  } = projectList;
  const [find, setFind] = useState(false),
    [filter, setFilter] = useState(""),
    [fold, setFold] = useState(false);
  const warmTimer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => clearTimeout(warmTimer.current),
    [signedIn, location.pathname],
  );
  function warm(path: string) {
    if (local) return;
    clearTimeout(warmTimer.current);
    warmTimer.current = window.setTimeout(() => {
      if (owner === currentOwner())
        void router.preloadRoute({
          to: "/",
          search: { repo: path, all: all ? "1" : undefined },
        });
    }, 120);
  }
  const gh = account.provider === "GitHub";
  const navButton = ([id, label, Icon]: (typeof nav)[number]) => (
    <button
      key={id}
      title={label}
      data-view={id}
      className={"nav " + (view === id ? "bg-tone font-medium" : "")}
      onPointerEnter={() => void router.preloadRoute({ to: viewPath(id) })}
      onFocus={() => void router.preloadRoute({ to: viewPath(id) })}
      onClick={() => home(id)}
    >
      <Icon />
      {label}
      {id === "attention" && attentionCount === undefined && (
        <span className="ml-auto w-5">
          <Skeleton kind="line" />
        </span>
      )}
      {id === "attention" && !!attentionCount && (
        <span className="ml-auto px-2 py-0.5 rounded-md bg-orange-500/15 text-warn text-xs font-semibold">
          {attentionCount}
        </span>
      )}
    </button>
  );
  if (!show) return null;
  return (
    <>
      <button
        className="fixed inset-0 bg-black/30 z-20 min-[900px]:hidden"
        aria-label="Close"
        onClick={close}
      />
      <aside className="bg-wash z-30 fixed min-[900px]:sticky top-0 h-dvh border-r w-[228px] shrink-0 flex flex-col px-3 py-4">
        <div className="pl-1 mb-7">
          <Brand />
        </div>
        <div className="hint ml-2.5 mb-2">
          {t("工作区", "Workspace")}
          {signedIn.demo ? " · Demo" : ""}
        </div>
        <div className="studio-nav space-y-1">
          {nav.slice(0, local ? 1 : -1).map(navButton)}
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
        <div className="studio-repos overflow-y-auto grow">
          {!fold && (
            <>
              {projects
                .filter((p) => p.toLowerCase().includes(filter.toLowerCase()))
                .map((p) => (
                  <button
                    title={p}
                    key={p}
                    className={
                      "nav project-shortcut mt-1.5 " +
                      (repo === p ? "bg-tone" : "")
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
              {projectQuery.isPending && loading && <Skeleton kind="sidebar" />}
              {projectQuery.isFetchingNextPage && <Skeleton kind="project" />}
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
  );
}
