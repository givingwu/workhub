import { expect, test } from "vitest";
import { ManagedRuntime } from "../packages/runtime/src/cloud/qoder.mts";
function fixture(kind: "qoder" | "claude-managed" = "qoder") {
  const claude = kind === "claude-managed";
  const controller = new AbortController();
  const calls: string[] = [];
  const agent = {
    id: "agent_test",
    tools: [] as unknown[],
    skills: [],
    mcp_servers: [],
    version: 2,
  };
  const session = {
    id: claude ? "sesn_test" : "sess_test",
    agent,
    environment_id: "env_test",
    resources: [] as unknown[],
    vault_ids: [] as string[],
  };
  const config = {
    token: "test-only",
    agent: agent.id,
    environment: session.environment_id,
  };
  const runtime = new ManagedRuntime(
    config,
    async (url, init) => {
      const prefix = claude
        ? "https://api.anthropic.com/v1/"
        : "https://api.qoder.com/api/v1/cloud/";
      expect(String(url).startsWith(prefix)).toBe(true);
      const path = String(url).slice(prefix.length);
      expect(new Headers(init?.headers).get("anthropic-beta")).toBe(
        claude ? "managed-agents-2026-04-01" : null,
      );
      calls.push(path);
      expect(init?.redirect).toBe("error");
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        "Bearer test-only",
      );
      if (path === "agents/agent_test") return Response.json(agent);
      if (path === "environments/env_test")
        return Response.json({ id: "env_test" });
      if (path === "sessions") {
        expect(JSON.parse(String(init?.body)).agent.version).toBe(2);
        return Response.json(session);
      }
      if (path.endsWith("/events")) {
        const text = JSON.parse(String(init?.body)).events[0].content[0].text;
        if (text === "abort") controller.abort();
        else expect(text).toBe("dispatch");
      }
      if (path.includes("events?")) {
        init?.signal?.throwIfAborted();
        return Response.json({
          data: [
            { type: "session.status_idle", stop_reason: { type: "end_turn" } },
            {
              type: "agent.message",
              content: [{ type: "text", text: "result" }],
            },
          ],
        });
      }
      return new Response(null, { status: 204 });
    },
    kind,
  );
  return { agent, runtime, session, calls, signal: controller.signal, config };
}
test("only a pinned, tool-free cloud session receives the dispatch", async () => {
  const { runtime, calls, signal } = fixture();
  const { version } = await runtime.inspect();
  expect(await runtime.run("dispatch", version, signal)).toEqual({
    text: "result",
    raw: "result",
    calls: [],
  });
  expect(calls.at(-1)).toBe("sessions/sess_test/archive");
});
test("policy and agent revision changes block disclosure", async () => {
  const { runtime, agent, session, calls, signal } = fixture();
  const { version } = await runtime.inspect();
  agent.version++;
  await expect(runtime.run("dispatch", version, signal)).rejects.toThrow(
    "QODER_CONFIG",
  );
  expect(calls).not.toContain("sessions");
  agent.version--;
  session.resources.push({});
  await expect(runtime.run("dispatch", version, signal)).rejects.toThrow(
    "QODER_POLICY",
  );
  expect(calls).not.toContain("sessions/sess_test/events");
  agent.tools.push({ enabled_tools: [] });
  expect((await runtime.inspect()).reason).toBe("QODER_POLICY");
});
test("cancellation uses fresh cleanup signals", async () => {
  const { runtime, signal, calls } = fixture();
  await expect(
    runtime.run("abort", (await runtime.inspect()).version, signal),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(calls.slice(-2)).toEqual([
    "sessions/sess_test/cancel",
    "sessions/sess_test/archive",
  ]);
});
test("no credentials or provider errors are returned to clients", async () => {
  const { config } = fixture();
  expect((await new ManagedRuntime({}).inspect()).reason).toBe("QODER_CONFIG");
  expect(
    await new ManagedRuntime(
      config,
      async () => new Response(config.token, { status: 401 }),
    ).inspect(),
  ).toEqual({ version: "", reason: "QODER_AUTH" });
});
test("Claude Managed Agents uses only its own endpoint and pins a clean session", async () => {
  const { runtime, signal, calls, session } = fixture("claude-managed");
  const { version } = await runtime.inspect();
  expect(version).toMatch(/^Claude Managed Agents/);
  expect((await runtime.run("dispatch", version, signal)).text).toBe("result");
  expect(calls.at(-1)).toBe("sessions/sesn_test/archive");
  calls.length = 0;
  session.vault_ids.push("secret");
  await expect(runtime.run("dispatch", version, signal)).rejects.toThrow(
    "QODER_POLICY",
  );
  expect(calls).not.toContain("sessions/sesn_test/events");
});
