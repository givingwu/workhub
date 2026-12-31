import { digest } from "@workhub/agent/workflow";
import type { Input } from "@workhub/contracts/api";
import { check } from "@workhub/providers";

type Receipt = { fingerprint: string; runId?: string };
type Storage = {
  get(key: string): unknown;
  put(key: string, value: Receipt): void;
};

export function automaticStarts(store: Storage) {
  const pending = new Set<string>();
  function lookup(input: Input<"startStatus">) {
    const { owner, repo, number, requestId } = input;
    const key = "autostart:" + digest([owner, repo, number, requestId]);
    const receipt = store.get(key) as Receipt | undefined;
    return { key, receipt, planning: pending.has(key) };
  }
  async function start<T>(
    input: Input<"autostart">,
    find: (id: string) => T | undefined,
    launch: (bind: (id: string) => void) => Promise<T>,
  ) {
    const { key, receipt, planning } = lookup(input);
    const fingerprint = digest([input.notes, input.lang, input.authorizeDraft]);
    if (receipt) {
      check(receipt.fingerprint === fingerprint, "STALE");
      const prior = receipt.runId && find(receipt.runId);
      if (prior) return prior;
      check(!planning, "ACTIVE");
      // A lost response is never permission to repeat a write.
      check(false, "STALE");
    }
    pending.add(key);
    try {
      store.put(key, { fingerprint });
      return await launch((runId) => store.put(key, { fingerprint, runId }));
    } finally {
      pending.delete(key);
    }
  }
  return { lookup, start };
}
