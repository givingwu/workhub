import { status } from "@/locales/workspace";
import {
  lane,
  short,
  type Issue,
  type State,
  type T,
} from "@/models/Workspace.model";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowUpRight,
  BookMarked,
  CircleDashed,
  CircleX,
  Clock3,
  MessageSquare,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { issueCardMessages } from "../../locales/issueCard";

type Props = {
  issue: Issue;
  runState?: State;
  t: T;
  q: URLSearchParams;
  repo: string;
  queue: boolean;
  list: boolean;
  onNavigate: () => void;
};
export default function IssueCard({
  issue,
  runState,
  t,
  q,
  repo,
  queue,
  list,
  onNavigate,
}: Props) {
  const labels = issueCardMessages(t);
  const [expanded, setExpanded] = useState(false);
  const tags = issue.labels ?? [];
  const colors = ["text-warn", "text-info", "text-muted", "text-good"];
  const laneIndex = lane(issue, runState);
  const link = (action: boolean) => ({
    to: "/issues/$number" as const,
    params: { number: String(issue.number) },
    search: {
      ...Object.fromEntries(q),
      issue: undefined,
      from: repo || "*",
      repo: issue.repo,
      view: queue ? "attention" : undefined,
      run: action && laneIndex !== 2 ? runState?.id : undefined,
      start: action && laneIndex === 2 ? "1" : undefined,
      tab: action && runState && laneIndex !== 2 ? "runs" : undefined,
    },
    onClick: (event: React.MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      onNavigate();
    },
  });
  const action = [
    runState?.status === "approval"
      ? labels.review
      : runState?.status === "review"
        ? labels.evidence
        : labels.inspect,
    labels.viewRun,
    runState ? labels.rerun : labels.start,
    runState ? labels.results : labels.viewIssue,
  ][laneIndex];
  const hasFailed = ["failed", "interrupted", "rejected"].includes(
    runState?.status || "",
  );
  const Icon = hasFailed
    ? CircleX
    : !runState
      ? CircleDashed
      : laneIndex === 0
        ? Clock3
        : Activity;
  return (
    <article
      className={
        "bg-paper rounded-[10px] border shadow-xs px-3 py-3 hover:border-muted/50 relative grid items-center gap-2.5 " +
        (list ? "lg:grid-cols-[1fr_2fr_1fr_1.3fr]" : "min-h-[138px]")
      }
    >
      <div
        className="row hint !gap-1 min-w-0 whitespace-nowrap"
        title={issue.repo}
      >
        <BookMarked className="size-3.5" />
        <span className="truncate">{short(issue.repo)}</span> #{issue.number}
        {!!issue.comments && (
          <span
            className="row !gap-1 ml-auto"
            aria-label={labels.comments + " " + issue.comments}
          >
            <MessageSquare className="size-3.5" />
            {issue.comments}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <Link
          {...link(false)}
          className="block text-left wrap-anywhere font-semibold text-[14px] before:absolute before:inset-0"
        >
          {issue.title}
        </Link>
        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 mt-2 text-[11px]">
            {(expanded ? tags : tags.slice(0, 2)).map((tag) => (
              <span
                key={tag.name}
                className="relative inline-flex items-center gap-1.5 bg-tone rounded-full px-2 py-0.5 max-w-full min-w-0"
                title={tag.name}
              >
                <span
                  className="size-2 rounded-full shrink-0 bg-muted ring-1 ring-muted/20"
                  style={{ backgroundColor: tag.color }}
                />
                <span className="truncate">{tag.name}</span>
              </span>
            ))}
            {tags.length > 2 && (
              <button
                type="button"
                className="relative rounded-md px-1.5 py-0.5 text-muted hover:bg-tone"
                aria-expanded={expanded}
                aria-label={expanded ? labels.collapse : labels.expand}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? labels.collapse : "+" + (tags.length - 2)}
              </button>
            )}
          </div>
        )}
      </div>
      <span
        className={
          "row !gap-1 text-xs justify-self-start rounded-md px-2 py-1 " +
          (hasFailed
            ? "text-bad bg-bad/5"
            : laneIndex === 0
              ? "text-warn bg-warn/5"
              : "bg-tone " + (runState ? colors[laneIndex] : "text-muted"))
        }
      >
        <Icon className="size-3.5" />
        {status(runState, t)}
      </span>
      <div className="row justify-between text-xs min-w-0">
        <span
          className="relative row !gap-1.5 text-muted min-w-0"
          title={issue.users.join(", ") || labels.unassigned}
        >
          {issue.users.length ? (
            <span className="flex -space-x-1.5 shrink-0">
              {issue.users.slice(0, 3).map((user) => (
                <span
                  key={user}
                  className="relative size-5 grid place-items-center bg-tone ring-2 ring-paper rounded-full text-[10px] font-medium"
                >
                  <span aria-hidden="true">
                    {Array.from(user)[0]?.toUpperCase()}
                  </span>
                  {issue.avatars?.[user] && (
                    <img
                      key={issue.avatars[user]}
                      src={issue.avatars[user]}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 size-full rounded-full object-cover bg-tone"
                      onError={(event) => {
                        event.currentTarget.hidden = true;
                      }}
                    />
                  )}
                </span>
              ))}
            </span>
          ) : (
            <UserRound className="size-3.5" />
          )}
          <span className="truncate">
            {issue.users.join(", ") || labels.unassigned}
          </span>
        </span>
        <Link
          {...link(true)}
          className="row !gap-1 relative shrink-0 font-medium"
        >
          {action}
          <ArrowUpRight className="size-3.5" />
        </Link>
      </div>
    </article>
  );
}
