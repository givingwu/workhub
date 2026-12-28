import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, lstatSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LocalRunner } from "../apps/runner/src/execution/runner.ts";
import { ModelDirectory } from "../packages/runtime/src/cloud/cloud.ts";
import {
  providers,
  type ModelConfig,
} from "../packages/contracts/src/runtime/cloud.ts";
import { contracts } from "../packages/contracts/src/api/api.mts";

test("cloud catalog isolates owners, pins models, rotates keys and never exposes them", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wh-models-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let token = "mock-1";
  let failure = 0;
  const models = new ModelDirectory(dir, async (url, init) => {
    const headers = new Headers(init?.headers);
    const claude = url === providers.Anthropic;
    assert.equal(init?.redirect, "error");
    assert.equal(
      headers.get(claude ? "x-api-key" : "authorization"),
      (claude ? "" : "Bearer ") + token,
    );
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, "test");
    assert.equal(body.tools, undefined);
    if (failure) return new Response(token, { status: failure });
    const text =
      body.messages[0].content === "decision"
        ? '{"action":"stop"}'
        : '{"ok":true}';
    return Response.json(
      claude
        ? { content: [{ type: "text", text }] }
        : { choices: [{ message: { content: text } }] },
    );
  });
  const owner = "account-1";
  assert.equal(
    contracts.cloudModels.input.safeParse({
      owner,
      add: { provider: "https://example.org", model: "a", apiKey: token },
    }).success,
    false,
  );
  for (const provider of Object.keys(providers) as ModelConfig["provider"][]) {
    const add = { provider, model: "test", apiKey: token };
    const [entry] = await models.catalog({ owner, add });
    assert.equal(JSON.stringify(entry).includes(token), false);
    assert.deepEqual(await models.catalog({ owner: "other" }), []);
    assert.equal(models.inspect(entry.id, "other").reason, "CLOUD_CONFIG");
    const target = models.inspect(entry.id, owner).version;
    const signal = new AbortController().signal;
    assert.equal(
      (await models.run(entry.id, target, "decision", signal)).text,
      '{"action":"stop"}',
    );
    await assert.rejects(
      models.run(entry.id, target + "changed", "decision", signal),
      /CLOUD_CONFIG/,
    );
    await assert.rejects(
      models.catalog({ owner: "other", remove: entry.id }),
      /CLOUD_CONFIG/,
    );
    failure = 401;
    await assert.rejects(models.catalog({ owner, add }), /CLOUD_AUTH/);
    failure = 0;
    token += "x";
    assert.deepEqual(
      await models.catalog({ owner, add: { ...add, apiKey: token } }),
      [entry],
    );
    assert.equal(
      (await models.run(entry.id, target, "decision", signal)).calls.length,
      0,
    );
    const file = join(dir, "cloud-models", entry.id.slice(4) + ".json");
    if (process.platform !== "win32") {
      assert.equal(lstatSync(file).mode & 0o777, 0o600);
      chmodSync(file, 0o644);
      assert.equal(models.inspect(entry.id).reason, "CLOUD_CONFIG");
      chmodSync(file, 0o600);
    }
    assert.deepEqual(await models.catalog({ owner, remove: entry.id }), []);
    await assert.rejects(
      models.run(entry.id, target, "decision", signal),
      /CLOUD_CONFIG/,
    );
  }
});

test("cloud verification cannot save after an account change", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wh-switch-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const models = new ModelDirectory(dir, async () =>
    Response.json({ choices: [{ message: { content: '{"ok":true}' } }] }),
  );
  const owner = "previous";
  const add: ModelConfig = {
    provider: "OpenAI",
    model: "test",
    apiKey: "mock",
  };
  await assert.rejects(
    models.catalog({ owner, add }, () => false),
    /AUTH/,
  );
  assert.deepEqual(await models.catalog({ owner }), []);
  const [entry] = await models.catalog({ owner, add }, () => true);
  const runner = new LocalRunner(dir);
  await assert.rejects(
    runner.preview(
      { provider: "GitHub", host: "github.com" },
      { repo: "sample/project" },
      entry.id,
    ),
    /CLOUD_CONFIG/,
  );
});
