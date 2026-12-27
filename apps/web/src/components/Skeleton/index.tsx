import { useTranslation } from "react-i18next";

export function Skeleton({
  kind = "panel",
}: {
  kind?:
    | "panel"
    | "board"
    | "list"
    | "line"
    | "diff"
    | "sidebar"
    | "project"
    | "shell";
}) {
  const en = useTranslation().i18n.language === "en";
  const label = en ? "Loading" : "正在加载";
  if (kind === "shell")
    return (
      <main className="min-h-dvh bg-wash grid md:grid-cols-[238px_1fr]">
        <div className="hidden md:block bg-paper p-5 border-r">
          <Skeleton kind="sidebar" />
        </div>
        <div className="p-6 space-y-6">
          <Skeleton kind="line" />
          <Skeleton kind="board" />
        </div>
      </main>
    );
  if (kind === "line")
    return (
      <span
        role="status"
        aria-label={label}
        className="inline-block w-24 max-w-full h-3 rounded bg-current opacity-20 motion-safe:animate-pulse"
      />
    );
  if (kind === "sidebar" || kind === "project")
    return (
      <div
        role="status"
        aria-label={label}
        aria-busy="true"
        data-skeleton={kind}
        className="motion-safe:animate-pulse"
      >
        {(kind === "sidebar" ? ["w-24", "w-32", "w-20", "w-28"] : ["w-24"]).map(
          (width) => (
            <div
              key={width}
              aria-hidden
              className="flex h-9 mt-1.5 items-center gap-2.5 pl-7 pr-3"
            >
              <span className="size-4 shrink-0 rounded bg-line" />
              <span className={width + " h-3 rounded bg-line"} />
            </div>
          ),
        )}
      </div>
    );
  const board = kind === "board";
  return (
    <div
      role="status"
      aria-label={label}
      aria-busy="true"
      data-skeleton={kind}
      className={
        board ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-4" : "space-y-3"
      }
    >
      {Array.from({ length: board ? 4 : kind === "list" ? 5 : 1 }, (_, i) => (
        <div aria-hidden key={i} className="panel motion-safe:animate-pulse">
          <div className="w-1/3 h-4 bg-line rounded" />
          {Array.from(
            { length: board ? 3 : kind === "diff" ? 12 : 2 },
            (_, j) =>
              board ? (
                <div className="border p-3 rounded-lg space-y-3" key={j}>
                  <div className="w-2/5 h-3 bg-tone rounded" />
                  <div className="h-3 bg-line rounded" />
                  <div className="w-3/5 h-3 bg-tone rounded" />
                </div>
              ) : (
                <div
                  key={j}
                  className={
                    "h-3 rounded bg-tone " + (j % 2 ? "w-3/5" : "w-5/6")
                  }
                />
              ),
          )}
        </div>
      ))}
    </div>
  );
}
