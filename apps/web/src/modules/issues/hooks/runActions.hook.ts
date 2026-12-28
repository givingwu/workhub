import { type Api, type Run } from "@/models/Workspace.model";
import { useRef, useState } from "react";

export function useRunActions(
  api: Api,
  target: { repo: string; number: number },
  selectedRun: Run | undefined,
  disabled: boolean,
  refetch: () => Promise<unknown>,
  changed: () => void,
) {
  const [error, fail] = useState(""),
    [acting, lock] = useState(false);
  const inFlight = useRef(false);
  const busy = acting || disabled;
  async function act(
    action:
      | "stop"
      | "seen"
      | "reject"
      | "approve"
      | { criterionId: string; outcome: "pass" | "fail"; reason: string },
    comment?: string,
  ) {
    if (busy || inFlight.current || !selectedRun) return;
    inFlight.current = true;
    lock(true);
    fail("");
    try {
      const input = {
        ...target,
        id: selectedRun.id,
        revision: selectedRun.revision,
      };
      if (typeof action === "object") {
        if (!selectedRun.snapshot) throw Error("STALE");
        await api.accept({
          ...input,
          ...action,
          snapshot: selectedRun.snapshot,
        });
      } else if (action === "approve" || action === "reject") {
        if (!selectedRun.pending) throw Error("STALE");
        await api[action]({
          ...input,
          token: selectedRun.pending.digest,
          ...(action === "reject" ? { comment } : {}),
        });
      } else await api[action](input);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      void refetch();
      changed();
      inFlight.current = false;
      lock(false);
    }
  }
  return { acting, busy, act, error, clearError: () => fail("") };
}
export type RunAction = ReturnType<typeof useRunActions>["act"];
