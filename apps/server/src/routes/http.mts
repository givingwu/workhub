import { monitorFrame, monitorRequest } from "@workhub/contracts/browser";
import { setTimeout as sleep } from "node:timers/promises";
import { createFactory } from "hono/factory";
import { validator } from "hono/validator";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { streamSSE, stream } from "hono/streaming";
import {
  contracts,
  type Action,
  type Input,
  type Output,
  runEvent,
} from "@workhub/contracts/api";
import { PublicError } from "@workhub/contracts/errors";
type Parser<T> = { parse: (value: unknown) => T };
type Endpoints = {
  [K in Action]: { input: Parser<Input<K>>; output: Parser<Output<K>> };
};
const endpoints: Endpoints = contracts;
type Dispatch = (
  action: Action | "events" | "monitor",
  input: object,
  signal?: AbortSignal,
) => Promise<unknown>;

const policy =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; media-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

export function createApp(
  port: number,
  handle: Dispatch,
  readAsset?: (path: string) => Promise<Uint8Array<ArrayBuffer>>,
) {
  const app = new Hono();
  const listeners = new Set<(data?: string) => void>();
  const close = () => {
    for (const send of listeners) send();
    listeners.clear();
  };
  function notify(type: string, step = "", seq = 0) {
    const payload = JSON.stringify(runEvent.parse({ type, step, seq }));
    for (const send of listeners) send(payload);
  }
  app.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("Content-Security-Policy", policy);
    c.header("X-Content-Type-Options", "nosniff");
    const { req } = c;
    const host = req.header("host");
    if (host !== "127.0.0.1:" + port && host !== "localhost:" + port)
      throw new PublicError("INVALID");
    if (req.method !== "GET" && req.method !== "POST")
      throw new PublicError("INVALID");
    // Same-origin EventSource requests may omit Origin.
    const origin = req.header("origin");
    const localStream =
      req.method === "GET" &&
      req.path === "/api/events" &&
      !origin &&
      req.header("sec-fetch-site") === "same-origin" &&
      req.header("accept") === "text/event-stream";
    if (
      req.path.startsWith("/api/") &&
      !localStream &&
      origin !== "http://" + host
    )
      throw new PublicError("INVALID");
    await next();
  });
  app.onError((e, c) =>
    c.json(
      {
        error:
          e instanceof PublicError
            ? e.message
            : "status" in e && e.status === 409
              ? "STALE"
              : "ERROR",
      },
      400,
    ),
  );
  app.get("/api/events", async (c) => {
    const session = await handle("events", {});
    if (
      !session ||
      typeof session !== "object" ||
      !("account" in session) ||
      !session.account
    )
      throw new PublicError("AUTH");
    return streamSSE(c, async (stream) => {
      // Only send invalidations. Coalesce bursts for slow clients, never queue logs.
      let pending: string | undefined,
        writing = false;
      await new Promise<void>((resolve) => {
        function done() {
          listeners.delete(send);
          resolve();
        }
        function send(data?: string) {
          if (!data) return done();
          pending = data;
          if (!writing) void flush().catch(done);
        }
        async function flush() {
          writing = true;
          while (pending && listeners.has(send)) {
            const data = pending;
            pending = undefined;
            await stream.writeSSE({ data });
          }
          writing = false;
        }
        listeners.add(send);
        stream.onAbort(done);
        void stream.write(": connected\n\n").catch(done);
      });
    });
  });
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: 100000,
      onError: (c) => c.json({ error: "INVALID" }, 400),
    }),
    async (c, next) => {
      if (c.req.header("content-type") !== "application/json")
        throw new PublicError("INVALID");
      await next();
    },
  );
  // Private, account-checked response, separate from the public invalidation stream.
  app.post("/api/monitor", async (c) => {
    const request = monitorRequest.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!request.success) throw new PublicError("INVALID");
    const read = await handle("monitor", request.data, c.req.raw.signal);
    if (typeof read !== "function") throw new PublicError("ACCESS");
    c.header("Content-Type", "application/x-ndjson");
    return stream(c, async (output) => {
      let stopped = false;
      const closeMonitor = (event?: string) => {
        if (!event) stopped = true;
      };
      listeners.add(closeMonitor);
      output.onAbort(() => {
        stopped = true;
      });
      try {
        const until = Date.now() + 120000;
        let heartbeat = 0;
        while (!stopped && Date.now() < until) {
          const frames = read();
          if (!frames) break;
          for (const frame of frames) {
            if (stopped) return;
            await output.writeln(JSON.stringify(monitorFrame.parse(frame)));
          }
          if (Date.now() >= heartbeat) {
            await output.writeln("");
            heartbeat = Date.now() + 10000;
          }
          await sleep(250);
        }
      } finally {
        listeners.delete(closeMonitor);
      }
    });
  });
  const factory = createFactory();
  function endpoint<K extends Action>(action: K) {
    const contract: Endpoints[K] = endpoints[action];
    return factory.createHandlers(
      validator("json", (value): Input<K> => {
        try {
          return contract.input.parse(value);
        } catch {
          throw new PublicError("INVALID");
        }
      }),
      async (c) => {
        const data =
          action === "assist"
            ? await handle(action, c.req.valid("json"), c.req.raw.signal)
            : await handle(action, c.req.valid("json"));
        if (["disconnect", "switchAccount"].includes(action)) close();
        if (
          [
            "autostart",
            "start",
            "seen",
            "approve",
            "reject",
            "stop",
            "accept",
          ].includes(action)
        )
          notify(action);
        const result: Output<K> = contract.output.parse(data);
        return c.json(result, 200);
      },
    );
  }
  const routes = app
    .post("/api/cloudModels", ...endpoint("cloudModels"))
    .post("/api/flowRuntime", ...endpoint("flowRuntime"))
    .post("/api/switchAccount", ...endpoint("switchAccount"))
    .post("/api/folder", ...endpoint("folder"))
    .post("/api/session", ...endpoint("session"))
    .post("/api/connect", ...endpoint("connect"))
    .post("/api/disconnect", ...endpoint("disconnect"))
    .post("/api/projects", ...endpoint("projects"))
    .post("/api/list", ...endpoint("list"))
    .post("/api/metrics", ...endpoint("metrics"))
    .post("/api/states", ...endpoint("states"))
    .post("/api/issue", ...endpoint("issue"))
    .post("/api/startStatus", ...endpoint("startStatus"))
    .post("/api/autostart", ...endpoint("autostart"))
    .post("/api/preview", ...endpoint("preview"))
    .post("/api/visualReport", ...endpoint("visualReport"))
    .post("/api/start", ...endpoint("start"))
    .post("/api/approve", ...endpoint("approve"))
    .post("/api/reject", ...endpoint("reject"))
    .post("/api/stop", ...endpoint("stop"))
    .post("/api/seen", ...endpoint("seen"))
    .post("/api/accept", ...endpoint("accept"))
    .post("/api/resolve", ...endpoint("resolve"))
    .post("/api/assist", ...endpoint("assist"))
    .post("/api/extensions", ...endpoint("extensions"))
    .post("/api/bots", ...endpoint("bots"))
    .post("/api/capabilities", ...endpoint("capabilities"));
  app.post("/api/:unknown", (c) => c.json({ error: "INVALID" }, 400));
  if (!readAsset) return { app: routes, notify, close };
  app.get("/", async (c) =>
    c.html(new TextDecoder().decode(await readAsset("index.html"))),
  );
  for (const file of ["favicon-light.svg", "favicon-dark.svg"]) {
    app.get("/" + file, async (c) => {
      c.header("Content-Type", "image/svg+xml");
      return c.body(await readAsset(file));
    });
  }
  app.get("/assets/:file", async (c) => {
    const file = c.req.param("file");
    if (!/^[\w.-]+\.(js|css)$/.test(file)) throw new PublicError("INVALID");
    c.header(
      "Content-Type",
      file.endsWith(".js") ? "text/javascript" : "text/css",
    );
    if (/-[\w-]{8}\.(js|css)$/.test(file))
      c.header("Cache-Control", "private, max-age=31536000, immutable");
    return c.body(await readAsset("assets/" + file));
  });
  return { app: routes, notify, close };
}

export type AppType = ReturnType<typeof createApp>["app"];
