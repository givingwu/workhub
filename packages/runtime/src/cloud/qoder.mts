import { managedAgents, type ManagedAgent } from "@workhub/contracts/cloud";
import { join } from "node:path";
import { readFileSync, lstatSync } from "node:fs";
import { runtimeHome } from "./cloud.ts";
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

type Config = { token?: string; agent?: string; environment?: string };
type Snapshot = {
  id: string;
  version: number;
  tools: unknown[];
  skills: unknown[];
  mcp_servers: unknown[];
  multiagent?: unknown;
  archived_at?: string;
};
type Session = {
  id: string;
  agent: Snapshot;
  environment_id: string;
  resources: unknown[];
  vault_ids: unknown[];
};
type Event = {
  type: string;
  stop_reason?: { type: string };
  content?: { type: string; text: string }[];
};
class Failure extends Error {}
const empty = (items: unknown[]) => Array.isArray(items) && !items.length;
function verify(agent: Snapshot, id: string) {
  if (
    agent.id !== id ||
    agent.archived_at ||
    !Number.isSafeInteger(agent.version) ||
    agent.version < 1 ||
    !empty(agent.tools) ||
    !empty(agent.skills) ||
    !empty(agent.mcp_servers) ||
    agent.multiagent
  )
    throw new Failure("QODER_POLICY");
}
export class ManagedRuntime {
  #config: Config;
  #fetch: typeof fetch;
  #kind: ManagedAgent;
  constructor(config: Config, request = fetch, kind: ManagedAgent = "qoder") {
    this.#kind = kind;
    this.#config = config;
    this.#fetch = request;
  }
  async #request<T>(
    path: string,
    signal: AbortSignal,
    body?: object,
    discard = false,
  ): Promise<T> {
    const claude = this.#kind === "claude-managed";
    const response = await this.#fetch(
      (claude
        ? "https://api.anthropic.com/v1/"
        : "https://api.qoder.com/api/v1/cloud/") + path,
      {
        method: body ? "POST" : "GET",
        redirect: "error",
        signal,
        headers: {
          ...(claude
            ? {
                "anthropic-version": "2026-10-21",
                "anthropic-beta": "managed-agents-2026-04-01",
              }
            : {}),
          Authorization: "Bearer " + this.#config.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok || discard) await response.body?.cancel();
    if (response.status === 401 || response.status === 403)
      throw new Failure("QODER_AUTH");
    if (!response.ok) throw new Failure("QODER_UNAVAILABLE");
    return discard ? (undefined as T) : response.json();
  }
  async #target(signal: AbortSignal) {
    const { agent, environment, token } = this.#config;
    if (
      !token ||
      !agent ||
      !environment ||
      !/^agent_[\w-]+$/.test(agent) ||
      !/^env_[\w-]+$/.test(environment)
    )
      throw new Failure("QODER_CONFIG");
    const [snapshot, env] = await Promise.all([
      this.#request<Snapshot>("agents/" + agent, signal),
      this.#request<{ id: string; archived_at?: string }>(
        "environments/" + environment,
        signal,
      ),
    ]);
    verify(snapshot, agent);
    if (env.id !== environment || env.archived_at)
      throw new Failure("QODER_CONFIG");
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([agent, environment]))
      .digest("hex")
      .slice(0, 12);
    return {
      agent,
      environment,
      revision: snapshot.version,
      version:
        managedAgents[this.#kind] +
        " · v" +
        snapshot.version +
        " · " +
        fingerprint,
    };
  }
  async inspect() {
    try {
      return {
        version: (await this.#target(AbortSignal.timeout(8000))).version,
        reason: null,
      };
    } catch (e) {
      return {
        version: "",
        reason: e instanceof Failure ? e.message : "QODER_UNAVAILABLE",
      };
    }
  }
  async run(prompt: string, expected: string, signal: AbortSignal) {
    let path = "",
      sent = false,
      completed = false;
    try {
      const { agent, environment, revision, version } =
        await this.#target(signal);
      if (version !== expected) throw new Failure("QODER_CONFIG");
      const session = await this.#request<Session>("sessions", signal, {
        agent: { type: "agent", id: agent, version: revision },
        environment_id: environment,
      });
      if (
        !(this.#kind === "qoder" ? /^sess_[\w-]+$/ : /^sesn_[\w-]+$/).test(
          session.id,
        )
      )
        throw new Failure("QODER_UNAVAILABLE");
      path = "sessions/" + session.id;
      verify(session.agent, agent);
      if (
        session.agent.version !== revision ||
        session.environment_id !== environment ||
        !empty(session.resources) ||
        !empty(session.vault_ids)
      )
        throw new Failure("QODER_POLICY");
      sent = true;
      await this.#request(
        path + "/events",
        signal,
        {
          events: [
            { type: "user.message", content: [{ type: "text", text: prompt }] },
          ],
        },
        true,
      );
      for (;;) {
        const { data } = await this.#request<{ data: Event[] }>(
          path + "/events?order=desc&limit=100",
          signal,
        );
        if (
          data.some((e) =>
            [
              "agent.tool_use",
              "session.error",
              "session.status_terminated",
            ].includes(e.type),
          )
        )
          throw new Failure("QODER_UNAVAILABLE");
        const idle = data.findIndex(
          (e) => e.type === "session.status_idle" && !!e.stop_reason,
        );
        if (idle >= 0) {
          if (data[idle].stop_reason?.type !== "end_turn")
            throw new Failure("QODER_UNAVAILABLE");
          const text = data
            .slice(idle + 1)
            .find((e) => e.type === "agent.message")
            ?.content?.filter((c) => c.type === "text")
            .map((c) => c.text)
            .join("")
            .trim();
          if (!text) throw new Failure("QODER_UNAVAILABLE");
          completed = true;
          return { text, raw: text, calls: [] };
        }
        await delay(1500, undefined, { signal });
      }
    } catch (e) {
      signal.throwIfAborted();
      throw e instanceof Failure ? e : new Failure("QODER_UNAVAILABLE");
    } finally {
      if (path) {
        const claude = this.#kind === "claude-managed";
        for (const action of completed || !sent
          ? ["archive"]
          : [claude ? "events" : "cancel", "archive"])
          await this.#request(
            path + "/" + action,
            AbortSignal.timeout(3000),
            action === "events" ? { events: [{ type: "user.interrupt" }] } : {},
            true,
          ).catch(() => {});
      }
    }
  }
}
const fallback = {
  token: process.env.WORKHUB_QODER_TOKEN,
  agent: process.env.WORKHUB_QODER_AGENT_ID,
  environment: process.env.WORKHUB_QODER_ENVIRONMENT_ID,
};
// Resolve per operation, keeping one consistent credential throughout a session.
export function managedRuntime(kind: ManagedAgent) {
  const make = (config: Config = {}) => new ManagedRuntime(config, fetch, kind);
  const path = join(runtimeHome(), kind + ".json");
  try {
    const file = lstatSync(path);
    if (
      !file.isFile() ||
      file.size > 8192 ||
      (process.platform !== "win32" && file.mode & 0o077)
    )
      return make();
    const { token, agent, environment } = JSON.parse(
      readFileSync(path, "utf8"),
    );
    if ([token, agent, environment].every((v) => typeof v === "string"))
      return make({ token, agent, environment });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      return make(kind === "qoder" ? fallback : {});
  }
  return make();
}
// Child processes, including local checks, must not inherit the service credential.
delete process.env.WORKHUB_QODER_TOKEN;
