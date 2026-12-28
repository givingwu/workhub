import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  lstatSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import {
  modelConfig,
  modelId,
  providers,
  type ModelConfig,
} from "@workhub/contracts/cloud";
import { check, PublicError } from "@workhub/contracts/errors";
import type { Input, Output } from "@workhub/contracts/api";

export const runtimeHome = () =>
  process.env.WORKHUB_HOME || join(homedir(), ".workhub");
function summary(owner: string, { provider, model }: ModelConfig) {
  const hash = createHash("sha256")
    .update(JSON.stringify([owner, provider, model]))
    .digest("hex");
  return { id: `llm:${hash}` as const, provider, model };
}
function version({ provider, model }: ModelConfig) {
  return "Cloud LLM · " + provider + " · " + model;
}
async function complete(
  config: ModelConfig,
  prompt: string,
  signal: AbortSignal,
  request: typeof fetch,
) {
  const { provider, model, apiKey } = config;
  const claude = provider === "Anthropic";
  try {
    const response = await request(providers[provider], {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        "Content-Type": "application/json",
        ...(claude
          ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
          : { Authorization: "Bearer " + apiKey }),
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        ...(claude ? { max_tokens: 4096 } : {}),
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new PublicError(
        [401, 403].includes(response.status)
          ? "CLOUD_AUTH"
          : "CLOUD_UNAVAILABLE",
      );
    }
    const data = await response.json();
    const text = claude
      ? data.content?.find((part: { type: string }) => part.type === "text")
          ?.text
      : data.choices?.[0]?.message?.content;
    check(typeof text === "string" && text.trim(), "CLOUD_UNAVAILABLE");
    return text.trim();
  } catch (error) {
    if (error instanceof PublicError) throw error;
    throw new PublicError("CLOUD_UNAVAILABLE");
  }
}
export class ModelDirectory {
  private dir: string;
  private request: typeof fetch;
  constructor(root = runtimeHome(), request = fetch) {
    this.dir = join(root, "cloud-models");
    this.request = request;
  }
  private path(id: string) {
    return join(this.dir, modelId.parse(id).slice(4) + ".json");
  }
  private read(id: string, expectedOwner?: string) {
    try {
      const path = this.path(id);
      const stat = lstatSync(path);
      check(
        stat.isFile() &&
          stat.size < 8192 &&
          (process.platform === "win32" || !(stat.mode & 0o077)),
        "CLOUD_CONFIG",
      );
      const { owner, ...input } = JSON.parse(readFileSync(path, "utf8"));
      const config = modelConfig.parse(input);
      check(
        typeof owner === "string" &&
          (!expectedOwner || expectedOwner === owner) &&
          summary(owner, config).id === id,
        "CLOUD_CONFIG",
      );
      return { owner, config };
    } catch {
      throw new PublicError("CLOUD_CONFIG");
    }
  }
  async catalog(
    { owner, add, remove }: Input<"cloudModels">,
    isCurrent?: () => boolean,
  ): Promise<Output<"cloudModels">["models"]> {
    check(!(add && remove), "INVALID");
    if (add) {
      const config = modelConfig.parse(add);
      const probe = await complete(
        config,
        'Reply with just {"ok":true} as JSON.',
        AbortSignal.timeout(18000),
        this.request,
      );
      try {
        check(
          JSON.parse(probe.replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ""))
            .ok === true,
          "CLOUD_UNAVAILABLE",
        );
      } catch {
        throw new PublicError("CLOUD_UNAVAILABLE");
      }
      // Verification can finish after another window has switched accounts.
      if (isCurrent) check(isCurrent(), "AUTH");
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const temp = join(this.dir, randomUUID() + ".tmp");
      writeFileSync(temp, JSON.stringify({ owner, ...config }), {
        mode: 0o600,
        flag: "wx",
      });
      try {
        renameSync(temp, this.path(summary(owner, config).id));
      } finally {
        rmSync(temp, { force: true });
      }
    }
    if (remove) {
      this.read(remove, owner);
      unlinkSync(this.path(remove));
    }
    let files: string[];
    try {
      files = readdirSync(this.dir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw new PublicError("CLOUD_CONFIG");
    }
    return files
      .filter((f) => /^[a-f0-9]{64}\.json$/.test(f))
      .flatMap((f) => {
        try {
          const row = this.read("llm:" + f.slice(0, -5), owner);
          return [summary(owner, row.config)];
        } catch {
          return [];
        }
      })
      .sort(
        (a, b) =>
          a.provider.localeCompare(b.provider) ||
          a.model.localeCompare(b.model),
      );
  }
  inspect(id: string, owner?: string) {
    try {
      return { version: version(this.read(id, owner).config), reason: null };
    } catch {
      return { version: "", reason: "CLOUD_CONFIG" };
    }
  }
  async run(id: string, target: string, prompt: string, signal: AbortSignal) {
    const { config } = this.read(id);
    check(version(config) === target, "CLOUD_CONFIG");
    const text = await complete(config, prompt, signal, this.request);
    return { text, raw: text, calls: [] };
  }
}
