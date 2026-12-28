import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
export async function generateStructured(
  schema: object,
  runtime: string,
  prompt: string,
  signal?: AbortSignal,
): Promise<unknown> {
  if (runtime !== "codex" && runtime !== "claude")
    throw Error("Unsupported planner runtime");
  const cwd = await mkdtemp(join(tmpdir(), "wh-instructions-"));
  try {
    const path = join(cwd, "output.json");
    await writeFile(path, JSON.stringify(schema));
    const args =
      runtime === "codex"
        ? [
            "-a",
            "never",
            "exec",
            "--ignore-user-config",
            "--ignore-rules",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "--disable",
            "shell_tool",
            "--disable",
            "multi_agent",
            "--disable",
            "apps",
            "--disable",
            "browser_use",
            "--disable",
            "image_generation",
            "-c",
            "mcp_servers={}",
            "--output-schema",
            path,
            "-",
          ]
        : [
            "-p",
            "--no-session-persistence",
            "--tools",
            "",
            "--strict-mcp-config",
            "--mcp-config",
            '{"mcpServers":{}}',
            "--permission-mode",
            "dontAsk",
            "--output-format",
            "json",
            "--json-schema",
            JSON.stringify(schema),
          ];
    const env = Object.fromEntries(
      [
        "HOME",
        "PATH",
        "USER",
        "LANG",
        "TMPDIR",
        "CODEX_HOME",
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "NO_PROXY",
      ]
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]]),
    );
    const stdout = await new Promise<string>((resolve, reject) => {
      const proc = execFile(
        runtime,
        args,
        { cwd, env, signal, timeout: 120000, maxBuffer: 1e6 },
        (err, text) => (err ? reject(Error("MODEL")) : resolve(text)),
      );
      proc.stdin?.on("error", () => {});
      proc.stdin?.end(prompt);
    });
    const data = JSON.parse(stdout);
    return runtime === "codex" ? data : data.structured_output;
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
