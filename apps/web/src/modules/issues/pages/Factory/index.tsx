import { useWorkspace } from "@/contexts/Workspace.context";
import { key, short } from "@/models/Workspace.model";
import { ChevronLeft, Inbox, MonitorPlay } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import FactoryMap from "../../components/FactoryMap";
import LiveBoard from "../../components/LiveBoard";

export default function Factory() {
  const {
    board: { q, t, go, latest, todo, search, projects },
    detail: { demo },
  } = useWorkspace();
  const live = q.get("view") === "live";
  const repo = q.get("repo") || "";
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = root.current?.animate(
      [
        { opacity: 0, transform: "translateY(10px) scale(.99)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 290, easing: "ease-out" },
    );
    return () => animation?.cancel();
  }, [live, repo]);
  const query = search.trim().toLowerCase();
  const filtered = latest.filter(
    (s) => (!repo || s.repo === repo) && key(s).toLowerCase().includes(query),
  );
  const repos = [
    ...new Set([...projects, ...latest.map((s) => s.repo)]),
  ].filter(
    (p) =>
      p.toLowerCase().includes(query) || filtered.some((s) => s.repo === p),
  );
  return (
    <div ref={root} className="space-y-4">
      <div className="row flex-wrap gap-3">
        {live && (
          <button
            className="btn"
            onClick={() => go({ view: "factory", repo: "" })}
          >
            <ChevronLeft />
            {t("工厂总览", "Project overview")}
          </button>
        )}
        <div className="mr-auto min-w-0">
          <h1 className="row flex-wrap">
            {live
              ? short(repo) || t("实时工作台", "Live Workspace")
              : t("工厂总览", "Project overview")}
            {demo && (
              <span className="hint rounded-md border px-1.5 py-0.5 tracking-normal">
                Demo
              </span>
            )}
          </h1>
          <p className="hint mt-1">
            {live
              ? repo || t("所有项目", "All projects")
              : "Your AI engineering team, at work."}
          </p>
        </div>
        <button className="btn" onClick={() => go({ view: "board", repo })}>
          {t("议题看板", "Issue Board")}
        </button>
        {!live && (
          <button
            className="btn"
            onClick={() => go({ view: "live", repo: "" })}
          >
            <MonitorPlay />
            {t("实时工作台", "Live Workspace")}
          </button>
        )}
        <button
          className="row rounded-lg border border-orange-500/30 bg-orange-500/10 text-warn font-semibold text-[13px] px-3 min-h-9"
          onClick={() => go({ view: "attention", repo: "" })}
        >
          <Inbox />
          {t("需要你", "Needs You")} · {todo.length}
        </button>
      </div>
      {live ? (
        <LiveBoard key={repo} repo={repo} />
      ) : (
        <FactoryMap repos={repos} states={filtered} />
      )}
    </div>
  );
}
