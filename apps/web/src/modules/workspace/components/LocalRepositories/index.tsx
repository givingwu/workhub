import { Skeleton } from "@/components/Skeleton";
import type { T } from "@/models/Workspace.model";
import { GitBranch, RefreshCw } from "lucide-react";
import type { Project } from "../../models/Project.model";
import ProjectIcon from "../ProjectIcon";

export default function LocalRepositories({
  items,
  projectLabel,
  repo,
  t,
  open,
  refresh,
  loading,
  search,
}: {
  items: Project[];
  projectLabel: (path: string) => string;
  repo: string;
  t: T;
  open: (repo: string) => void;
  refresh: () => void;
  loading: boolean;
  search: string;
}) {
  const matches = items.filter((item) =>
    repo
      ? item.name === repo
      : item.name.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="space-y-4">
      <div className="row flex-wrap">
        <h1>{t("本地仓库", "Local repositories")}</h1>
        <button className="btn ml-auto" disabled={loading} onClick={refresh}>
          <RefreshCw
            className={loading ? "motion-safe:animate-spin" : undefined}
          />
          {t("重新扫描", "Rescan")}
        </button>
      </div>
      {!!items[0]?.skipped && (
        <p role="alert">
          {t("无法读取的目录数", "Unreadable folders")} · {items[0].skipped}
        </p>
      )}
      {repo && (
        <button className="btn" onClick={() => open("")}>
          {t("全部仓库", "All repositories")}
        </button>
      )}
      {loading && !items.length && <Skeleton kind="list" />}
      {!matches.length && (!loading || !!items.length) && (
        <p>{t("没有找到匹配的 Git 仓库", "No matching Git repositories")}</p>
      )}
      {!!matches.length && (
        <div className="divide-y border rounded-xl overflow-hidden">
          {matches.map((item) => (
            <button
              key={item.name}
              title={item.name}
              className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-wash"
              onClick={() => open(repo ? "" : item.name)}
            >
              <ProjectIcon src={item.icon} />
              <span className="flex-1 min-w-0 truncate font-medium">
                {projectLabel(item.name)}
              </span>
              {item.branch && (
                <span className="row hint max-w-[40%]">
                  <GitBranch />
                  <span className="truncate">{item.branch}</span>
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
