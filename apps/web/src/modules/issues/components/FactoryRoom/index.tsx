import { useCardMotion } from "../../hooks/card-motion.hook";
import { useWorkspace } from "@/contexts/Workspace.context";
import type { Run } from "@/models/Workspace.model";
import { status } from "@/locales/workspace";
import { ArrowUpRight, CircleCheck, Monitor, Workflow } from "lucide-react";
import type { FactoryTask } from "../../utils/factoryTasks.util";
import TeamIcon from "../TeamIcon";
import RunMonitors from "../RunMonitor";

export default function FactoryRoom({
  run,
  tasks,
}: {
  run: Run;
  tasks: FactoryTask[];
}) {
  const board = useCardMotion();
  const {
    detail: { t, go, demo },
  } = useWorkspace();

  const historyOnly = !run.trace?.assignments.length;
  const labels = [
    t("待执行", "Planned"),
    t("执行中", "Building"),
    t("验证中", "Verifying"),
    t("需要你", "Needs you"),
    historyOnly ? t("已记录", "Recorded") : t("已完成", "Done"),
  ];
  const open = (tab: string) => go({ tab, run: run.id });
  const memory = [
    run.notes,
    run.scope,
    ...run.criteria.filter((item) => item !== run.issue.title),
  ].filter(Boolean);
  const workflow = Array.from(
    new Map(
      [
        ...tasks,
        ...tasks.filter((task) => task.stage > 0 && task.stage < 4),
      ].map((task) => [task.bot, task]),
    ).values(),
  );
  const patch = run.pending?.patch || (!run.diffUnavailable && run.diff);
  const decision = run.trace?.decisions.at(-1);
  return (
    <section className="factory-room">
      <div className="room-context">
        <h3>Goal</h3>
        <strong className="line-clamp-3">
          {run.issue.body.split(/\n\s*\n/)[0].trim() || run.issue.title}
        </strong>
        <h3>Memory</h3>
        {memory.length ? (
          <ul>
            {memory.map((item, i) => (
              <li key={i} className="flex items-start gap-2 mb-2">
                <CircleCheck className="mt-0.5 text-muted" />
                {item}
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">
            {t("没有额外约束", "No additional constraints")}
          </p>
        )}
        <h3>Workflow · {tasks.length}</h3>
        <div className="row">
          <TeamIcon index={0} />
          <div>
            <b>FlowAgent</b>
            <p className="hint">{status(run, t)}</p>
          </div>
        </div>
        <ol className="workflow-path">
          {workflow.map((task) => (
            <li key={task.id}>
              <TeamIcon name={task.bot} index={task.index} />
              <div className="min-w-0">
                <b>{task.bot}</b>
                <p className="hint truncate" title={task.title}>
                  {task.title}
                </p>
              </div>
              <span className="ml-auto hint" title={labels[task.stage]}>
                {["◷", "◔", "◔", "!", "✓"][task.stage]}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="room-stage min-w-0 space-y-4">
        {!tasks.length && (
          <p className="hint">
            {t(
              "尚未记录分派或执行事件。",
              "No assignments or events recorded yet.",
            )}
          </p>
        )}
        <div ref={board} className="task-lanes">
          {labels.map((label, stage) => {
            const items = tasks.flatMap((task, i) =>
              task.stage === stage ? [{ task, i }] : [],
            );
            return (
              <section
                key={stage}
                className="work-lane"
                data-warning={stage === 3}
              >
                <h2 className="row justify-between">
                  {label}
                  <span className="hint">{items.length}</span>
                </h2>
                {items.map(({ task, i }) => (
                  <details
                    className="work-task"
                    data-task={task.id}
                    data-stage={stage}
                    key={task.id}
                  >
                    <summary>
                      <span className="line-clamp-3">{task.title}</span>
                      <span className="row my-2 font-normal">
                        <TeamIcon
                          name={task.bot}
                          index={task.index}
                          size={20}
                        />
                        {task.bot}
                        <span className="hint ml-auto">
                          T{String(i + 1).padStart(2, "0")}
                        </span>
                      </span>
                      <span className="hint line-clamp-2">
                        {task.note || task.step}
                      </span>
                      {(stage === 1 || stage === 2) && (
                        <progress aria-label={labels[stage]} />
                      )}
                    </summary>
                    <p className="my-2">{task.title}</p>
                    <p className="hint">{task.note}</p>
                    <button className="btn mt-2" onClick={() => open("runs")}>
                      {t("执行记录", "Run details")}
                      <ArrowUpRight />
                    </button>
                  </details>
                ))}
                {stage === 3 && run.pending && (
                  <button
                    className="primary w-full"
                    onClick={() => open("runs")}
                  >
                    {t("处理审批", "Review approval")}
                  </button>
                )}
              </section>
            );
          })}
        </div>
        <div className="row flex-wrap">
          <Monitor />
          <h2>Live Workspace</h2>
          <span className="hint">
            {demo
              ? t("模拟演示", "Demo")
              : run.status === "running"
                ? t("运行中", "Running")
                : t("运行记录", "Run snapshot")}
          </span>
          <button
            className="live-evidence btn ml-auto"
            onClick={() => open("acceptance")}
          >
            {t("查看证据", "View evidence")}
            <ArrowUpRight />
          </button>
        </div>
        <div className="session-grid">
          <RunMonitors
            states={[
              { ...run, repo: run.issue.repo, number: run.issue.number },
            ]}
            open={(_, tab) => open(tab)}
            single
          />
          <section className="session-pane">
            <h3>
              <Workflow />
              FlowAgent
            </h3>
            <p>
              {decision?.reason || run.events.at(-1)?.summary || status(run, t)}
            </p>
            <button onClick={() => open("runs")}>
              <TeamIcon index={0} size={20} />
              {t("执行记录", "Run details")} ↗
            </button>
          </section>
          {patch && (
            <section className="session-pane">
              <h3>{t("代码变更", "Changes")}</h3>
              <pre>{patch.slice(0, 600)} </pre>
              <button onClick={() => open("changes")}>
                <TeamIcon index={1} size={20} />
                {t("查看变更", "View changes")} ↗
              </button>
            </section>
          )}
          <section className="session-pane">
            <h3>
              {run.report?.length
                ? t("验收证据", "Evidence")
                : t("验收条件", "Acceptance criteria")}
            </h3>
            <p>
              {run.report
                ?.map((row) => row.result + " · " + row.expected)
                .join("\n") ||
                run.criteria.join("\n") ||
                t("尚无验收记录", "No evidence yet")}
            </p>
            <button onClick={() => open("acceptance")}>
              <TeamIcon index={3} size={20} />
              {t("验收报告", "Acceptance report")} ↗
            </button>
          </section>
        </div>
      </div>
    </section>
  );
}
