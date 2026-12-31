import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { StartRunProps } from "./startRun.hook";

export function startKey(owner: string, url: string) {
  return "workhub.start:" + owner + ":" + url;
}

export function useStartRecovery({
  owner,
  issue,
  api,
  created,
}: Pick<StartRunProps, "owner" | "issue" | "api" | "created">) {
  const key = startKey(owner, issue.url);
  const [requestId, setRequestId] = useState(() => sessionStorage.getItem(key));
  const query = useQuery({
    queryKey: ["startStatus", key, requestId],
    enabled: !!requestId,
    queryFn: ({ signal }) =>
      api.startStatus(
        { repo: issue.repo, number: issue.number, requestId: requestId! },
        signal,
      ),
    refetchInterval: (q) =>
      q.state.data?.planning || q.state.error ? 3000 : false,
    gcTime: 0,
  });
  useEffect(() => {
    if (
      !requestId ||
      !query.data ||
      query.data.planning ||
      sessionStorage.getItem(key) !== requestId
    )
      return;
    if (query.data.run) {
      sessionStorage.removeItem(key);
      created(query.data.run);
    }
  }, [created, key, query.data, requestId]);
  return {
    recovering: !!requestId,
    checking: query.isFetching || (!query.isError && !!query.data?.planning),
    offline: query.isError || query.isPaused,
    missing: !!requestId && query.data?.planning === false && !query.data.run,
    check: () => query.refetch(),
    begin() {
      const id = crypto.randomUUID();
      sessionStorage.setItem(key, id);
      return id;
    },
    recover: () => setRequestId(sessionStorage.getItem(key)),
    clear() {
      sessionStorage.removeItem(key);
      setRequestId(null);
    },
  };
}
