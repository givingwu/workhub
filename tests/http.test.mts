import { rpc } from "../apps/web/src/services/WorkhubApi.service.ts";
import { it, expect, vi } from "vitest";
import { createApp } from "../apps/server/src/routes/http.mts";
type RuntimeInput = Parameters<typeof rpc.flowRuntime>[0];
// @ts-expect-error The client cannot select arbitrary executables.
const invalidRuntime: RuntimeInput = { owner: "o", kind: "custom-command" };
const origin = "http://127.0.0.1:4317";
const headers = {
  host: "127.0.0.1:4317",
  origin,
  "content-type": "application/json",
};
it("checks host, origin, JSON, size and operation before dispatch", async () => {
  const action = vi.fn(async () => ({ demo: true, gitlabHosts: [] }));
  const { app } = createApp(4317, action);
  const send = (
    override: Record<string, string>,
    body = "{}",
    op = "session",
  ) =>
    app.request(origin + "/api/" + op, {
      method: "POST",
      headers: { ...headers, ...override },
      body,
    });
  for (const bad of [
    { origin: "https://example.com" },
    { host: "example.com" },
    { "content-type": "text/plain" },
  ] as Record<string, string>[])
    expect((await send(bad)).status).toBe(400);
  for (const body of [
    "{",
    '{"number":-1}',
    JSON.stringify({ notes: "x".repeat(100000) }),
  ])
    expect((await send({}, body)).status).toBe(400);
  expect((await send({}, "{}", "unknown")).status).toBe(400);
  expect(action).not.toHaveBeenCalled();
  const response = await send({});
  expect(await response.json()).toEqual({ demo: true, gitlabHosts: [] });
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-security-policy")).toContain(
    "frame-ancestors 'none'",
  );
});
it("authenticates event streams and sends only invalidation metadata", async () => {
  const { app, notify, close } = createApp(4317, async () => ({
    account: { login: "test" },
  }));
  const connect = (h: Record<string, string>) =>
    app.request(origin + "/api/events", {
      headers: { host: headers.host, ...h },
    });
  expect((await connect({})).status).toBe(400);
  expect((await connect({ origin: "https://example.com" })).status).toBe(400);
  const response = await connect({
    "sec-fetch-site": "same-origin",
    accept: "text/event-stream",
  });
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  expect((await reader.read()).value).toMatch(/connected/);
  notify("step.started", "dispatch-1", 5);
  expect((await reader.read()).value).toBe(
    'data: {"type":"step.started","step":"dispatch-1","seq":5}\n\n',
  );
  close();
  expect((await reader.read()).done).toBe(true);
});

it("rejects missing, mixed or extra operation fields before touching the runner", async () => {
  const action = vi.fn(async () => ({}));
  const { app } = createApp(4317, action);
  const ref = { owner: "o", repo: "a/b", number: 1 };
  const run = { ...ref, id: "run", revision: 2 };
  const send = (op: string, data: object) =>
    app.request(origin + "/api/" + op, {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    });
  for (const [op, data] of [
    ["issue", { ...ref, number: "1" }],
    ["approve", run],
    ["stop", { ...run, token: "stale" }],
    [
      "accept",
      { ...run, reason: "test", outcome: "pass", criterionId: "AC-1" },
    ],
    ["start", { ...ref, id: "run", criteria: ["changed"] }],
    ["list", { ...ref, page: 0 }],
    ["projects", { page: 2 }],
    ["folder", { path: "/tmp" }],
    ["switchAccount", { owner: "o", host: "example.com" }],
    ["flowRuntime", invalidRuntime],
    ["events", {}],
    ["disconnect", { owner: "o" }],
  ] as const)
    expect((await send(op, data)).status).toBe(400);
  expect(action).not.toHaveBeenCalled();
  expect((await send("approve", { ...run, token: "valid" })).status).toBe(200);
  expect(action).toHaveBeenCalledExactlyOnceWith("approve", {
    ...run,
    token: "valid",
  });
});

it("filters internal fields and never exposes invalid service output", async () => {
  const { app } = createApp(4317, async () => ({
    issues: [],
    more: false,
    internal: "hidden",
  }));
  const post = (name: string, data: object) =>
    app.request(origin + "/api/" + name, {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    });
  const list = await post("list", {
    owner: "o",
    repo: "a/b",
    page: 1,
    mine: true,
  });
  expect(await list.json()).toEqual({ issues: [], more: false });
  const invalid = await post("issue", { owner: "o", repo: "a/b", number: 1 });
  expect(invalid.ok).toBe(false);
  expect(await invalid.json()).toEqual({ error: "ERROR" });
});

it("round-trips the generated client through Hono and propagates cancellation and public errors", async () => {
  const action = vi.fn(async () => ["sample/repo"]);
  const { app } = createApp(4317, action);
  const controller = new AbortController();
  let signal: AbortSignal | undefined;
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    signal = init.signal ?? undefined;
    return app.request(origin + path, {
      ...init,
      headers: { ...headers, ...init.headers },
    });
  });
  try {
    const data = { owner: "o", page: 1 };
    expect(await rpc.projects(data, controller.signal)).toEqual([
      "sample/repo",
    ]);
    expect(action).toHaveBeenCalledExactlyOnceWith("projects", data);
    controller.abort();
    expect(signal?.aborted).toBe(true);
    await expect(rpc.projects({ ...data, page: 0 })).rejects.toThrow("INVALID");
    expect(action).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
