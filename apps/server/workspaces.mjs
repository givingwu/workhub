import { delimiter, join } from "node:path";
import { access, constants, stat } from "node:fs/promises";
// Other CLIs are discovered by name only. Never run an unsupported adapter.
export async function detectTools() {
  const names = [
    "gemini",
    "opencode",
    "aider",
    "copilot",
    "cursor-agent",
    "qwen",
    "kimi",
    "amp",
    "goose",
    "pi",
  ];
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat"] : [""];
  return (
    await Promise.all(
      names.map(async (name) => {
        for (const dir of dirs)
          for (const ext of exts) {
            const file = join(dir, name + ext);
            try {
              await access(file, constants.X_OK);
              if ((await stat(file)).isFile()) return name;
            } catch {
              continue;
            }
          }
      }),
    )
  ).filter(Boolean);
}
