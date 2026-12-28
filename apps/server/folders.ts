import type { Dirent } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readdir, readFile, lstat, realpath } from "node:fs/promises";
import { join, basename, relative, sep } from "node:path";
import { check } from "@workhub/contracts/errors.ts";

const run = promisify(execFile);
export async function chooseFolder() {
  const commands: Partial<Record<NodeJS.Platform, string[]>> = {
    darwin: [
      "osascript",
      "-e",
      'POSIX path of (choose folder with prompt "Workhub · Local Folder")',
    ],
    win32: [
      "powershell.exe",
      "-NoProfile",
      "-STA",
      "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.FolderBrowserDialog; if ($d.ShowDialog() -eq 'OK') { [Console]::OutputEncoding=[Text.Encoding]::UTF8; Write-Output $d.SelectedPath }",
    ],
    linux: ["zenity", "--file-selection", "--directory", "--title=Workhub"],
  };
  const [file, ...args] = commands[process.platform] ?? [];
  check(file, "PICKER");
  try {
    const { stdout } = await run(file, args, { timeout: 55000 });
    const path = stdout.replace(/\r?\n$/, "");
    if (!path) return null;
    return await realpath(path);
  } catch (error) {
    const e = error as { stderr?: string; code?: number };
    if (
      e.stderr?.includes("(-128)") ||
      (file === "zenity" && e.code === 1 && !e.stderr)
    )
      return null;
    check(false, "PICKER");
  }
}

async function smallFile(path: string, limit: number) {
  const stat = await lstat(path).catch(() => null);
  if (stat?.isFile() && stat.size <= limit)
    return readFile(path).catch(() => null);
}
async function repository(dir: string, root: string, entries: Dirent[]) {
  const head = (await smallFile(join(dir, ".git", "HEAD"), 1024))
    ?.toString()
    .trim();
  const branch =
    head?.match(/^ref: refs\/heads\/(.+)$/)?.[1] ??
    head?.match(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)?.[0].slice(0, 10);
  if (!branch) return;
  const name = relative(root, dir).split(sep).join("/") || ".";
  const icon = entries.find(
    (e) => e.isFile() && /^(favicon|icon|logo)\.png$/i.test(e.name),
  );
  const bytes = icon && (await smallFile(join(dir, icon.name), 32768));
  return {
    name,
    branch,
    icon:
      bytes?.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "data:image/png;base64," + bytes.toString("base64")
        : undefined,
  };
}
export async function scanFolder(root: string) {
  check(root && (await realpath(root).catch(() => null)) === root, "FOLDER");
  const dirs = [root],
    repos: Array<
      NonNullable<Awaited<ReturnType<typeof repository>>> & { skipped?: number }
    > = [];
  let skipped = 0;
  async function visit(dir: string) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(
      () => null,
    );
    if (!entries) {
      check(dir !== root, "FOLDER");
      skipped++;
      return;
    }
    const git = entries.find((e) => e.name === ".git");
    if (git) {
      // Linked worktrees and submodules point to another Git directory.
      if (!git.isDirectory()) return;
      const repo = await repository(dir, root, entries);
      if (repo)
        repos.push({
          ...repo,
          name: basename(root) + (repo.name === "." ? "" : "/" + repo.name),
        });
    }
    for (const entry of entries)
      if (
        entry.isDirectory() &&
        !entry.name.startsWith(".") &&
        entry.name !== "node_modules"
      )
        dirs.push(join(dir, entry.name));
  }
  while (dirs.length) await Promise.all(dirs.splice(-16).map(visit));
  repos.sort((a, b) => a.name.localeCompare(b.name));
  return { repos, skipped };
}
