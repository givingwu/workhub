import { basename, delimiter, join } from "node:path";
import { access, constants, stat } from "node:fs/promises";
import { digest } from "@workhub/bots/workflow.mts";
import { check } from "@workhub/contracts/errors.mjs";
import { chooseFolder, scanFolder } from "./folders.mjs";

// Prior versions kept only the current account and the identity on each run.
export function restoreAccounts(store) {
  if (store.get("accounts")) return;
  const byKey = new Map();
  for (const item of [
    store.get("account"),
    ...store.runs().map((r) => r.account),
  ]) {
    if (!item || !["GitHub", "GitLab"].includes(item.provider)) continue;
    const { provider, host, login, id } = item;
    if (![host, login, id].every((value) => typeof value === "string" && value))
      continue;
    const account = { provider, host, login, id };
    byKey.set(digest(account), account);
  }
  store.put("accounts", Array.from(byKey.values()));
}
export function accounts(store) {
  return (store.get("accounts") ?? []).map((account) => ({
    key: digest(account),
    account,
  }));
}
export function remember(store, { provider, host, login, id }) {
  const account = { provider, host, login, id };
  store.put("accounts", [
    account,
    ...accounts(store)
      .filter((item) => item.key !== digest(account))
      .map((item) => item.account),
  ]);
}
export async function openFolder(store, demo) {
  const path = demo ? "Demo" : await chooseFolder();
  if (!path) return null;
  const account = {
    provider: "Local",
    host: "localhost",
    login: basename(path) || path,
    id: digest(path),
  };
  check(!store.get("account"), "AUTH");
  store.put("folder:" + account.id, path);
  return account;
}
export async function localProjects(store, account, demo) {
  if (demo)
    return [
      { name: "Demo/web", branch: "main" },
      { name: "Demo/services/api", branch: "develop" },
    ];
  const { repos, skipped } = await scanFolder(
    store.get("folder:" + account.id),
  );
  if (skipped && !repos.length) check(false, "FOLDER");
  if (skipped) repos[0].skipped = skipped;
  return repos;
}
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
