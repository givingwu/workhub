import { readFile } from "node:fs/promises";
import { serve } from "@hono/node-server";
import { createApp } from "./routes/http.mts";
import { dispatch, engine, port } from "./bootstrap/bootstrap.ts";
const dist = new URL("../../../dist/", import.meta.url);
const { app, notify, close } = createApp(port, dispatch, (path) =>
  readFile(new URL(path, dist)),
);
if ("storage" in engine)
  engine.storage.subscribe(({ type, step, seq }) => notify(type, step, seq));
const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () =>
  console.log("Workhub http://127.0.0.1:" + port),
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => {
    close();
    server.close(async () => {
      if ("close" in engine) await engine.close();
    });
  });
