import type { T } from "@/models/Workspace.model";
import type { Result } from "@/services/WorkhubApi.service";
import { GitBranch, RefreshCw } from "lucide-react";
import ProjectIcon from "../ProjectIcon";
export type Project = Exclude<Result<"projects">[number], string>;
export default function LocalRepositories({
  items,
  repo,
  t,
  open,
  refresh,
  loading,
  search,
}: {
  items: Project[];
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
          <RefreshCw />
          {t("重新扫描", "Rescan")}
        </button>
      </div>
      <p className="text-muted">
        {t(
          "只读浏览所选目录中的 Git 仓库。查看远端议题请切换至对应平台账号。",
          "Browse Git repositories in this folder. Switch to a platform account for remote issues.",
        )}
      </p>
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
      {!matches.length && !loading && (
        <p>{t("没有找到匹配的 Git 仓库", "No matching Git repositories")}</p>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {matches.map((item) => (
          <button
            key={item.name}
            className="panel text-left hover:bg-wash"
            onClick={() => open(repo ? "" : item.name)}
          >
            <span className="row font-medium">
              <ProjectIcon src={item.icon} />
              {item.name}
            </span>
            <span className="row hint">
              <GitBranch />
              {item.branch ||
                t("链接工作树或子模块", "Linked worktree or submodule")}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
