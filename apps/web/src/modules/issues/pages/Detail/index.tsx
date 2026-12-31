import "../../board.css";
import type { Go } from "@/contexts/Workspace.context";
import { message, status } from "@/locales/workspace";
import {
  type Api,
  type Run,
  type T,
  active,
  key,
} from "@/models/Workspace.model";
import { issueOptions } from "@/services/Workspace.service";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, ExternalLink, Play } from "lucide-react";
import { useState } from "react";
import DraftDelivery from "../../components/DraftDelivery";
import IssueBody from "../../components/IssueBody";
import IssueStatus from "../../components/IssueStatus";
import RunChanges from "../../components/RunChanges";
import RunReport from "../../components/RunReport";
import { startKey } from "../../components/StartRunDrawer/recovery.hook";
import StartRunDrawer from "../../components/StartRunDrawer";
import { isDelivering } from "../../utils/delivery.util";

import EvidenceDesk from "../../components/EvidenceDesk";
import TeamIcon from "../../components/TeamIcon";
import { factoryTasks } from "../../utils/factoryTasks.util";
import FactoryRoom from "../../components/FactoryRoom";
import RunDetails from "../../components/RunDetails";
import { useRunActions } from "../../hooks/runActions.hook";
type Props = {
  owner: string;
  api: Api;
  t: T;
  q: URLSearchParams;
  go: Go;
  repo: string;
  number: number;
  changed: () => void;
  demo: boolean;
};

const time = (at: string) => new Date(at).toLocaleString();
export default function Detail({
  api,
  t,
  q,
  go,
  repo,
  number,
  changed,
  demo,
  owner,
}: Props) {
  const {
    data,
    error: readError,
    isFetching: retrying,
    refetch,
  } = useQuery({
    ...issueOptions(owner, repo, number),
    refetchInterval: (query) =>
      query.state.data?.history[0]?.status === "running" ||
      query.state.data?.history.some(isDelivering)
        ? query.state.error
          ? 8000
          : 12000
        : false,
  });
  const [openedAt] = useState(() => performance.now());
  const loadError = readError
    ? ["TimeoutError", "TypeError"].includes(readError.name)
      ? readError.name
      : readError.message || "UNKNOWN"
    : "";
  const tab = q.get("tab") || "overview",
    id = q.get("run"),
    latest = data?.history[0],
    selectedRun = id ? data?.history.find((run) => run.id === id) : latest;
  const room =
    selectedRun && (tab === "map" || tab === "acceptance")
      ? selectedRun
      : undefined;
  const tasks = room ? factoryTasks(room, t) : [];
  const tabs = [
    { id: "map", label: "Factory Map" },
    { id: "overview", label: t("概览", "Overview") },
    { id: "runs", label: "Workflow Runs · " + (data?.history.length ?? 0) },
    { id: "changes", label: t("变更", "Changes") },
    { id: "acceptance", label: t("验收", "Acceptance") },
    { id: "delivery", label: t("交付", "Delivery") },
  ];
  const { acting, busy, act, error, clearError } = useRunActions(
    api,
    { repo, number },
    selectedRun,
    !!loadError || (retrying && !!data),
    refetch,
    changed,
  );
  const back = () =>
    go({
      repo: q.get("from") === "*" ? "" : q.get("from") || repo,
      from: "",
      issue: "",
      tab: "",
      run: "",
      start: "",
    });

  const open = (run: Run) => {
    go({ run: run.id, tab: "runs", start: "" }, true);
    changed();
    void refetch();
  };
  const legacyRetry =
    tab === "acceptance" &&
    selectedRun?.status === "interrupted" &&
    !selectedRun.acceptancePlan &&
    !selectedRun.visualReportVersion;
  const rerun = () => go({ start: "1" });
  const issue = data?.issue;
  return (
    <>
      {!issue && (
        <button className="row text-muted" onClick={back}>
          <ArrowLeft />
          {t("返回", "Back")}
        </button>
      )}

      <IssueStatus
        t={t}
        overview={tab === "overview"}
        error={loadError}
        cached={!!data}
        retrying={retrying}
        retry={() => {
          void refetch();
        }}
      />
      {error && (
        <p role="alert" className="text-bad">
          {message(error, t)}{" "}
          <button
            className="btn"
            onClick={() => {
              clearError();
              void refetch();
            }}
          >
            {t("重试", "Retry")}
          </button>
        </p>
      )}
      {selectedRun?.diffUnavailable && (
        <div className="panel text-bad" role="alert">
          {t(
            "无法读取工作树差异，请检查本机仓库。",
            "Worktree diff unavailable. Check the local checkout.",
          )}{" "}
          <button
            className="btn"
            onClick={() => void refetch()}
            disabled={retrying}
          >
            {t("重试", "Retry")}
          </button>
        </div>
      )}
      {data && issue && (
        <>
          {room && (
            <div className="room-toolbar">
              <button
                className="btn"
                onClick={() =>
                  tab === "map" ? back() : go({ tab: "map", run: room.id })
                }
              >
                <ArrowLeft />
                {tab === "map" ? t("议题", "Issues") : "Factory Map"}
              </button>
              {tab === "map" && <TeamIcon index={0} size={30} />}
              <h2>{tab === "map" ? "Factory Map" : "Evidence"}</h2>
              <button
                className="truncate text-muted"
                onClick={() => go({ tab: "overview" })}
              >
                /　#{issue.number}　{issue.title}
              </button>
              <select
                aria-label={t("切换运行", "Switch run")}
                value={room.id}
                onChange={(e) => go({ run: e.target.value })}
              >
                {data.history.map((v, i) => (
                  <option key={v.id} value={v.id}>
                    Run #{data.history.length - i}
                  </option>
                ))}
              </select>
              {tab === "map" ? (
                <>
                  <button className="ml-auto" onClick={() => open(room)}>
                    FlowAgent
                  </button>
                  <span className="text-good">
                    •　
                    {
                      tasks.filter((task) => [1, 2].includes(task.stage)).length
                    }{" "}
                    {t("执行中", "working")}
                  </span>
                  <span className="text-warn">
                    •　{tasks.filter((task) => task.stage === 3).length}{" "}
                    {t("需要你", "needs you")}
                  </span>
                  <button
                    className="primary"
                    onClick={() => go({ tab: "acceptance", run: room.id })}
                  >
                    {t("查看证据", "View evidence")}
                  </button>
                </>
              ) : (
                <span className="ml-auto text-warn">•　{status(room, t)}</span>
              )}
            </div>
          )}
          <div className="room-heading row flex-wrap gap-y-3">
            <div className="flex min-w-0 flex-1 basis-80 items-start gap-3">
              <button
                className="shrink-0 rounded-md border p-2 hover:bg-tone"
                aria-label={t("返回", "Back")}
                title={t("返回", "Back")}
                onClick={back}
              >
                <ArrowLeft />
                <span className="sr-only">{t("返回", "Back")}</span>
              </button>
              <h1 className="text-xl leading-8 [overflow-wrap:anywhere]">
                {issue.title}{" "}
                <span className="inline-flex align-middle rounded-full bg-good/10 px-2.5 py-1 leading-4 font-medium text-good text-xs">
                  {issue.closed ? t("已关闭", "Closed") : t("开放", "Open")}
                </span>
              </h1>
            </div>
            <a
              className="btn"
              target="_blank"
              rel="noreferrer"
              href={issue.url}
            >
              <ExternalLink />
              {t("原始议题", "Source")}
            </a>
            {active(latest) ? (
              <button className="primary" onClick={() => open(latest!)}>
                {t("查看运行", "View run")}
              </button>
            ) : (
              !issue.closed && (
                <button className="primary" disabled={busy} onClick={rerun}>
                  <Play />
                  {latest
                    ? t("再次运行", "Run again")
                    : t("启动运行", "Start run")}
                </button>
              )
            )}
          </div>
          <div className="room-links row justify-between flex-wrap border-b gap-x-4 pb-2">
            <nav className="flex flex-wrap gap-x-3 sm:gap-x-4 text-xs sm:text-[13px]">
              {tabs.map(({ id, label }) => (
                <button
                  key={id}
                  aria-current={tab === id ? "page" : undefined}
                  className={
                    "sm:px-1 py-2 border-b-2 font-medium " +
                    (tab === id
                      ? "border-ink"
                      : "border-transparent text-muted hover:text-ink")
                  }
                  onClick={() =>
                    go({
                      tab: id,
                      run:
                        id === "overview" || id === "runs"
                          ? ""
                          : (selectedRun?.id ?? ""),
                    })
                  }
                >
                  {id === "runs" ? (
                    <>
                      <span className="sm:hidden">
                        {t("运行", "Runs")} · {data.history.length}
                      </span>
                      <span className="hidden sm:inline">{label}</span>
                    </>
                  ) : (
                    label
                  )}
                </button>
              ))}
            </nav>
            {selectedRun &&
              ["map", "changes", "delivery", "acceptance"].includes(tab) && (
                <div className="row flex-wrap max-w-full">
                  <select
                    aria-label="Run"
                    className="max-w-full text-xs font-mono bg-wash shadow-none rounded-md"
                    value={selectedRun.id}
                    onChange={(e) => go({ run: e.target.value })}
                  >
                    {data.history.map((v, i) => (
                      <option key={v.id} value={v.id}>
                        Run #{data.history.length - i} · {v.id.slice(0, 8)} ·{" "}
                        {new Date(v.started).toLocaleString(
                          t("zh-CN", "en-GB"),
                          {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          },
                        )}
                      </option>
                    ))}
                  </select>
                  {tab === "changes" && selectedRun.diff && (
                    <>
                      <a
                        className="btn ml-2"
                        download={selectedRun.id + ".diff"}
                        href={
                          "data:text/plain;charset=utf-8," +
                          encodeURIComponent(selectedRun.diff)
                        }
                      >
                        <Download />
                        Diff
                      </a>
                    </>
                  )}
                </div>
              )}
          </div>
          {tab === "overview" ? (
            <div className="grid lg:grid-cols-[2fr_1fr] gap-5">
              <section className="panel">
                <IssueBody
                  heading={t("议题原文", "Description")}
                  issue={issue}
                  t={t}
                />
              </section>
              <aside className="panel">
                <h2>{t("议题信息", "Issue details")}</h2>
                <p>{key(issue)}</p>
                <p>{issue.users.join(", ") || "—"}</p>
                <p>{status(latest, t)}</p>
                {latest && (
                  <button className="btn" onClick={() => open(latest)}>
                    {t("最近运行", "Latest run")} · {latest.id.slice(0, 8)}
                  </button>
                )}
              </aside>
            </div>
          ) : !data.history.length ? (
            <section className="panel">
              <h2>{t("暂无运行", "No runs yet")}</h2>
              <p>
                {t(
                  "启动后，FlowAgent 的任务分派和验收证据会出现在这里。",
                  "Start a run to see FlowAgent assignments and evidence.",
                )}
              </p>
            </section>
          ) : tab === "runs" && !id ? (
            <div className="panel">
              {data.history.map((v) => (
                <button
                  key={v.id}
                  onClick={() => go({ run: v.id })}
                  className="nav flex-wrap border-b py-3"
                >
                  {v.id.slice(0, 8)} · {v.workflow} · {v.step}{" "}
                  <span className="ml-auto">
                    {status(v, t)} · {time(v.started)}
                  </span>
                </button>
              ))}
            </div>
          ) : !selectedRun ? (
            <p>{message("ACCESS", t)}</p>
          ) : tab === "map" ? (
            <FactoryRoom key={selectedRun.id} run={selectedRun} tasks={tasks} />
          ) : ["changes", "acceptance", "delivery"].includes(tab) ? (
            <section className="space-y-3 min-w-0">
              {tab === "acceptance" && (
                <EvidenceDesk
                  key={selectedRun.id}
                  run={selectedRun}
                  owner={owner}
                  t={t}
                  onOpen={() =>
                    go({
                      tab: selectedRun.pending ? "runs" : "delivery",
                      run: selectedRun.id,
                    })
                  }
                />
              )}
              {tab === "acceptance" && (
                <div className="row flex-wrap">
                  <h2>Evidence</h2>
                  <span className="hint">
                    {selectedRun.report?.filter((r) => r.result === "pass")
                      .length ?? 0}{" "}
                    /{" "}
                    {selectedRun.report?.length ?? selectedRun.criteria.length}{" "}
                    {t("通过", "passed")}
                  </span>
                  <button
                    className="btn ml-auto"
                    onClick={() => go({ tab: "map", run: selectedRun.id })}
                  >
                    ← Factory Map
                  </button>
                </div>
              )}
              {tab === "changes" ? (
                <RunChanges r={selectedRun} t={t} key={selectedRun.id} />
              ) : tab === "delivery" ? (
                <DraftDelivery run={selectedRun} t={t} />
              ) : (
                <RunReport
                  owner={owner}
                  run={selectedRun}
                  retry={
                    legacyRetry && !active(latest) && !issue.closed && !busy
                      ? rerun
                      : undefined
                  }
                  t={t}
                  key={selectedRun.id}
                />
              )}
            </section>
          ) : (
            <RunDetails {...{ selectedRun, t, go, busy, acting, act, demo }} />
          )}
          {q.has("start") &&
            ((!active(latest) && !issue.closed) ||
              sessionStorage.getItem(startKey(owner, issue.url))) && (
              <StartRunDrawer
                openedAt={openedAt}
                key={owner + issue.url}
                owner={owner}
                additionalBotIds={data.additionalBotIds}
                localOnly={legacyRetry || data.localBrowser}
                legacyRetry={legacyRetry}
                configured={
                  legacyRetry ? selectedRun?.criteria : data.suggested
                }
                {...{ issue, t, api, demo }}
                close={() => go({ start: "" }, true)}
                created={open}
              />
            )}
        </>
      )}
    </>
  );
}
