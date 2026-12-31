import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const model = "gpt-6.3-astra";
export const codeSchema = {
  type: "object",
  additionalProperties: false,
  required: ["source"],
  properties: { source: { type: "string" } },
};
export const usage = () => ({
  calls: 0,
  input: 0,
  cached: 0,
  output: 0,
  measured: 0,
});
export type Ask = (
  prompt: string,
  schema: unknown,
  role: string,
) => Promise<string>;

export function live(stats: ReturnType<typeof usage>): Ask {
  return async (prompt, schema, role) => {
    if (stats.calls >= 12) throw Error("model call budget");
    const dir = await mkdtemp(join(tmpdir(), "wh-model-"));
    try {
      const args = [
        "-a",
        "never",
        "exec",
        "--ignore-user-config",
        "--ignore-rules",
        "--ephemeral",
        "--no-read-memories",
        "--no-subagents",
        "--web-search",
        "disabled",
        "--disable",
        "shell_tool",
        "--disable",
        "apps",
        "--disable",
        "browser_use",
        "--disable",
        "image_generation",
        "--sandbox",
        "read-only",
        "--skip-git-repo-check",
        "-m",
        model,
        "--effort",
        "low",
        "--json",
      ];
      if (schema) {
        await writeFile(join(dir, "response.json"), JSON.stringify(schema));
        args.push("--output-schema", "response.json");
      }
      stats.calls++;
      const output = await new Promise<string>((resolve, reject) => {
        const child = execFile(
          "codex",
          [...args, "-"],
          { cwd: dir, timeout: 90000, maxBuffer: 2000000 },
          (e, stdout) =>
            e
              ? reject(Error("Codex process failed or timed out"))
              : resolve(stdout),
        );
        child.stdin?.on("error", () => {});
        child.stdin?.end(prompt);
      });
      let text = "",
        done = false;
      for (const line of output.trim().split("\n")) {
        const e = JSON.parse(line);
        if (e.type === "item.completed" && e.item.type === "agent_message")
          text = e.item.text;
        if (e.type === "turn.completed") {
          done = true;
          if (e.usage) {
            stats.input += e.usage.input_tokens;
            stats.cached += e.usage.cached_input_tokens ?? 0;
            stats.output += e.usage.output_tokens;
            stats.measured++;
          }
        }
      }
      if (!text || !done) throw Error("Incomplete response");
      console.log(role, stats.calls, stats.output);
      return text;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
}
