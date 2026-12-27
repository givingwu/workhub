import { startTransition, useState, useEffect, useEffectEvent } from "react";
import {
  key,
  type Api,
  type Issue,
  type State,
} from "@/models/Workspace.model";

const MAX_CONCURRENT_LOADS = 4;
export type Batch = {
  issues: Issue[];
  more: boolean;
  page: number;
  error?: string;
  retryRefresh?: boolean;
};

type BatchOptions = {
  api: Api;
  sources: string[];
  mine: boolean;
  queue: boolean;
  todo: State[];
  refresh: number;
  initialBatches?: Record<string, Batch>;
};
export function useIssueBatches({
  api,
  sources,
  mine,
  queue,
  todo,
  refresh,
  initialBatches,
}: BatchOptions) {
  const [attempt, advanceAttempt] = useState(0);
  const [batches, setBatches] = useState<Record<string, Batch>>(
    initialBatches ?? {},
  );
  const [retry, setRetry] = useState("");
  const request = JSON.stringify([sources, refresh, attempt]);
  const [completed, setCompletedRequest] = useState<string>();
  const pending = completed !== request;
  // Read the current page and retry state at the start of a load. Each batch
  // updates that state and must not start another round of requests.
  const readBatch = useEffectEvent(() => ({ sources, todo, batches, retry }));
  useEffect(() => {
    const { sources, todo, batches, retry } = readBatch();
    let cancelled = false;

    const paths = sources.slice();
    async function loadNextSource() {
      while (paths.length && !cancelled) {
        const path = paths.shift()!;
        const previous = batches[path];
        if (retry && retry !== path) continue;
        let data: Batch = { issues: [], more: false, page: 0 };
        try {
          if (queue) {
            const state = todo.find((state) => key(state) === path)!;
            const result = await api.issue({
              repo: state.repo,
              number: state.number,
            });
            data.issues = [result.issue];
          } else {
            // Refresh all visible pages. Pagination resumes at the first missing page.
            const append = retry && previous && !previous.retryRefresh;
            const target = append
              ? previous.page + 1
              : Math.max(previous?.page ?? 0, 1);
            if (append) data = { ...previous, error: undefined };
            for (let page = data.page + 1; page <= target; page++) {
              const result = await api.list({
                repo: path,
                page,
                mine,
              });
              data = {
                issues: [...data.issues, ...result.issues],
                more: result.more,
                page,
              };
              if (!result.more) break;
            }
          }
        } catch (e) {
          data = {
            ...(previous ?? data),
            error: (e as Error).message,
            retryRefresh: !retry || previous?.retryRefresh,
          };
        }
        if (!cancelled)
          startTransition(() =>
            setBatches((prev) =>
              !cancelled ? { ...prev, [path]: data } : prev,
            ),
          );
      }
    }
    async function loadSources() {
      await Promise.all(
        Array.from({ length: MAX_CONCURRENT_LOADS }, loadNextSource),
      );
      if (!cancelled) {
        startTransition(() => {
          setCompletedRequest(request);
          setRetry("");
        });
      }
    }
    void loadSources();
    return () => {
      cancelled = true;
    };
  }, [request, mine, queue, api]);
  const load = (path: string) => {
    setRetry(path);
    advanceAttempt((v) => v + 1);
  };
  return { batches, pending, load };
}
