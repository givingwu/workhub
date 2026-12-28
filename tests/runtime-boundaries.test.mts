import { it, expect, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createApp } from "../apps/server/src/routes/http.mts";
import { Storage } from "../packages/database/src/store.mts";
import { openSqlite } from "../packages/database/src/sqlite.mts";

it("serves injected assets without filesystem access and rejects unsafe paths", async () => {
  const read = vi.fn(async (name: string) => new TextEncoder().encode(name));
  const { app } = createApp(4317, async () => ({}), read);
  const host = "127.0.0.1:4317";
  const get = (path: string) =>
    app.request("http://" + host + path, { headers: { host } });
  const index = await get("/");
  expect(await index.text()).toBe("index.html");
  expect(index.headers.get("cache-control")).toBe("no-store");
  const js = await get("/assets/app-12345678.js");
  expect(js.headers.get("content-type")).toContain("javascript");
  expect(js.headers.get("cache-control")).toContain("immutable");
  expect(await js.text()).toBe("assets/app-12345678.js");
  expect((await get("/assets/..%2Fother.js")).ok).toBe(false);
  expect((await get("/assets/data.sqlite")).ok).toBe(false);
  for (const theme of ["dark", "light"]) {
    const file = "favicon-" + theme + ".svg";
    const icon = await get("/" + file);
    expect(icon.headers.get("content-type")).toContain("image/svg+xml");
    expect(await icon.text()).toBe(file);
  }
  expect((await get("/favicon-other.svg")).ok).toBe(false);
  expect(read).toHaveBeenCalledTimes(4);
});

it("uses the injected connection for leases and replay across rollback and restart", () => {
  const root = mkdtempSync(join(tmpdir(), "workhub-replay-"));
  const open = vi.fn(openSqlite);
  let store: Storage | undefined;
  const key = "decision:test";
  const request = { decision: "approve" };
  const execute = vi.fn(() => ({ id: "run" }));
  try {
    store = new Storage(root, open);
    expect(open.mock.calls.map(([file]) => basename(file))).toEqual([
      "service-lease.sqlite",
      "flowtory.sqlite",
    ]);
    expect(() => new Storage(root)).toThrow(/owns this data directory/);
    const first = store;
    expect(() =>
      first.transaction(() => {
        first.idempotent(key, request, () => ({ id: "aborted" }));
        throw Error("rollback");
      }),
    ).toThrow("rollback");
    expect(store.replay(key, request)).toBeUndefined();
    store.idempotent(key, request, execute);
    store.close();
    store = undefined;
    store = new Storage(root, open);
    const reopened = store;
    expect(reopened.replay(key, request)).toEqual({ id: "run" });
    expect(reopened.idempotent(key, request, execute)).toEqual({ id: "run" });
    for (const lookup of [
      () => reopened.replay(key, { decision: "reject" }),
      () => reopened.idempotent(key, { decision: "reject" }, execute),
    ])
      expect(lookup).toThrow(expect.objectContaining({ status: 409 }));
    expect(execute).toHaveBeenCalledTimes(1);
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
});
