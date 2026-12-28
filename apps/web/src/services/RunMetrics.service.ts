// Keep only anonymous timings and counts in this browser, scoped to the account and mode.
export function runMetrics(owner: string, demo: boolean) {
  const key = "workhub.metrics.v1." + (demo ? "demo." : "live.") + owner;
  function read(): { opened: number; started: number; times: number[] } {
    try {
      const obj = JSON.parse(localStorage.getItem(key) ?? "null");
      if (
        Number.isSafeInteger(obj?.opened) &&
        Number.isSafeInteger(obj?.started) &&
        Array.isArray(obj.times) &&
        obj.times.every(Number.isFinite)
      )
        return obj;
    } catch {}
    return { opened: 0, started: 0, times: [] };
  }
  function record(elapsed?: number) {
    const counts = read();
    if (elapsed === undefined) counts.opened++;
    else {
      counts.started++;
      counts.times = counts.times
        .slice(-499)
        .concat(Math.max(0, Math.round(elapsed)));
    }
    try {
      localStorage.setItem(key, JSON.stringify(counts));
    } catch {
      /* Metrics cannot block a run. */
    }
  }
  const { opened, started, times } = read();
  times.sort((a, b) => a - b);
  const middle = Math.floor(times.length / 2);
  const median = times.length
    ? (times[middle] + times[Math.floor((times.length - 1) / 2)]) / 2
    : null;
  return { record, opened, started, median };
}
