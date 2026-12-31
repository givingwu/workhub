import { useCardMotion } from "../../hooks/card-motion.hook";
import { useState } from "react";
import { ArrowUpRight, CircleAlert } from "lucide-react";
import { useWorkspace } from "@/contexts/Workspace.context";
import { key, type Issue, type State } from "@/models/Workspace.model";
import { status } from "@/locales/workspace";
import TeamIcon from "../TeamIcon";
import { decision, role } from "../../locales/factory";
import IssueCard from "../IssueCard";

const stages = [
  "draft",
  "ready",
  "in-dev",
  "in-test",
  "in-verify",
  "ready-release",
  "done",
];
function traditionalStage(issue: Issue) {
  const index = stages.findIndex((stage) =>
    issue.labels?.some((tag) => tag.name === "status::" + stage),
  );
  if (index >= 0) return index;
  return issue.closed ? 6 : 7;
}
function aiStage(issue: Issue, run?: State) {
  if (run?.status === "running") return role(run) >= 3 ? 2 : 1;
  if (run?.status === "approval") return 3;
  if (issue.closed || (run?.status === "review" && run.outcome === "pass"))
    return 4;
  return run ? 3 : 0;
}
export default function IssueLanes({
  rows,
  states,
  rememberBoard,
  provider,
  traditional,
}: {
  rows: Issue[];
  states: Map<string, State>;
  rememberBoard: () => void;
  provider: string;
  traditional: boolean;
}) {
  const board = useCardMotion();
  const {
    board: { q, t, go },
  } = useWorkspace();
  const [picked, pick] = useState("");
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const [drag, dragging] = useState("");
  const [over, setOver] = useState<number>();
  const [moves, setMoves] = useState(new Map<string, number>());
  const selected =
    rows.find((i) => key(i) === (drag || picked)) ??
    rows.find((i) => states.get(key(i))?.status === "approval") ??
    rows[0];
  const state = states.get(key(selected));
  const labels = traditional
    ? [
        t("草稿", "Draft"),
        t("待开发", "Ready"),
        t("开发中", "In dev"),
        t("测试中", "In test"),
        t("验收中", "In verify"),
        t("待发布", "Ready release"),
        t("完成", "Done"),
        t("无状态标签", "Unlabeled"),
      ]
    : [
        t("待开始", "Planned"),
        t("执行中", "Building"),
        t("验证中", "Verifying"),
        t("需要你", "Needs you"),
        t("已通过 / 关闭", "Passed / Closed"),
      ];
  const tagValue = (prefix: string) =>
    selected.labels
      ?.find((tag) => tag.name.startsWith(prefix))
      ?.name.slice(prefix.length);
  const stage = moves.get(key(selected)) ?? traditionalStage(selected);
  const repo = q.get("repo") || "";
  function open() {
    rememberBoard();
    go({
      issue: String(selected.number),
      repo: selected.repo,
      from: repo || "*",
      tab: state ? "map" : "overview",
      run: state?.id || "",
    });
  }
  function move(id: string, index: number) {
    const next = new Map(moves);
    const item = rows.find((i) => key(i) === id);
    if (!item) return;
    if (traditionalStage(item) === index) next.delete(id);
    else next.set(id, index);
    setMoves(next);
    pick(id);
  }
  return (
    <>
      {traditional && (
        <div className="preview-note row hint flex-wrap" role="status">
          {t(
            "拖拽仅预览状态变化，不会修改远端议题。",
            "Drag to preview status changes locally. Remote issues stay unchanged.",
          )}
          {moves.size > 0 && (
            <button className="underline" onClick={() => setMoves(new Map())}>
              {t("撤销预览", "Reset preview")} ({moves.size})
            </button>
          )}
        </div>
      )}
      <div ref={board} className="issue-lanes" data-traditional={traditional}>
        {labels.map((name, index) => {
          const items = rows.filter(
            (i) =>
              (traditional
                ? (moves.get(key(i)) ?? traditionalStage(i))
                : aiStage(i, states.get(key(i)))) === index,
          );
          if (traditional && index === 7 && !items.length) return null;
          return (
            <section
              key={name}
              className="work-lane"
              data-warning={!traditional && index === 3}
              data-target={over === index}
              data-unlabeled={traditional && index === 7}
              data-stage={index}
              onDragOver={(event) => {
                if (drag && traditional && index < 7) {
                  event.preventDefault();
                  setOver(index);
                  setPointer({ x: event.clientX, y: event.clientY });
                }
              }}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                )
                  setOver(undefined);
              }}
              onDrop={(event) => {
                if (!drag || index >= 7) return;
                event.preventDefault();
                move(drag, index);
                setOver(undefined);
                dragging("");
              }}
            >
              <h2 className="row justify-between">
                {name}
                <span className="hint">{items.length}</span>
              </h2>
              {traditional && index < 7 && (
                <div className="hint mb-3">status::{stages[index]}</div>
              )}
              {items.map((issue) => {
                const id = key(issue),
                  run = states.get(id);
                return (
                  <div
                    key={id}
                    className="lane-card"
                    data-task={id}
                    data-stage={index}
                    data-selected={id === key(selected)}
                    data-dragging={id === drag}
                    draggable={traditional}
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/plain", id);
                      const blank = document.createElement("canvas");
                      event.dataTransfer.setDragImage(blank, 0, 0);
                      dragging(id);
                    }}
                    onDragEnd={() => {
                      dragging("");
                      setOver(undefined);
                    }}
                  >
                    <IssueCard
                      {...{ issue, t, q, repo, traditional }}
                      runState={run}
                      queue={false}
                      list={false}
                      onNavigate={rememberBoard}
                      onSelect={() => pick(id)}
                    />
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
      {drag && over !== undefined && (
        <div
          className="drag-preview"
          style={{ left: pointer.x, top: pointer.y }}
          aria-hidden="true"
        >
          <div className="issue-tile">
            <span className="hint">#{selected.number}</span>
            <strong>{selected.title}</strong>
            <div className="row mt-auto justify-between">
              {tagValue("type::") || t("议题", "Issue")} {tagValue("prio::")}
              <TeamIcon
                name={state?.assignedBot || selected.users[0]}
                index={state ? role(state) : 0}
                size={20}
              />
            </div>
          </div>
          <b>
            {t("预览移动", "Preview move")} #{selected.number} → status::
            {stages[over]}
          </b>
        </div>
      )}
      <section className="issue-summary">
        <div>
          <h2 className="truncate">
            <span className="text-good mr-3">#{selected.number}</span>
            {selected.title}
          </h2>
          <p className="line-clamp-2 mt-3">
            {selected.body && selected.body !== selected.title
              ? selected.body
              : selected.repo}
          </p>
          <dl>
            <div>
              <dt>{provider}</dt>
              <dd className="text-info">
                {stages[stage] ??
                  (selected.closed ? t("已关闭", "Closed") : t("开放", "Open"))}
              </dd>
            </div>
            <div>
              <dt>{t("优先级", "Priority")}</dt>
              <dd className="text-bad">
                {tagValue("prio::")?.toUpperCase() || "—"}
              </dd>
            </div>
            <div>
              <dt>{t("里程碑", "Milestone")}</dt>
              <dd>{tagValue("milestone::") || "—"}</dd>
            </div>
          </dl>
        </div>
        <div>
          <div className="row font-semibold">
            <TeamIcon index={0} size={22} /> FlowAgent{" "}
            {state && " · Run " + state.id.split("-")[0].slice(0, 8)}
          </div>
          <p className="hint mt-3 truncate">
            {state?.botPath?.join(" → ") || state?.assignedBot || selected.repo}
          </p>
          <p
            className={
              state?.status === "approval"
                ? "row mt-7 font-medium text-warn"
                : "row mt-7 font-medium"
            }
          >
            <CircleAlert />
            {status(state, t)}
          </p>
          <p className="hint line-clamp-2 mt-1">
            {state && state.status !== "running"
              ? decision(state, t)
              : selected.users.join(", ") || t("未指派", "Unassigned")}
          </p>
        </div>
        <div className="summary-actions">
          {traditional && (
            <label className="grid gap-1 hint">
              {t("预览状态", "Preview status")}
              <select
                className="text-ink"
                value={moves.get(key(selected)) ?? traditionalStage(selected)}
                onChange={(e) => move(key(selected), Number(e.target.value))}
              >
                {labels.map((s, k) => (
                  <option
                    key={s}
                    value={k}
                    disabled={k === 7 && traditionalStage(selected) !== 7}
                  >
                    {s}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="primary" onClick={open}>
            {state
              ? t("打开执行工作间", "Open Factory Map")
              : t("查看议题", "View issue")}
            <ArrowUpRight />
          </button>
        </div>
      </section>
    </>
  );
}
