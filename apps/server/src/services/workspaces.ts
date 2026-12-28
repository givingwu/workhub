import type { Account } from "@workhub/runner/types";
import { homedir } from "node:os";
import { basename, delimiter, join } from "node:path";
import { access, constants, stat } from "node:fs/promises";
import { digest } from "@workhub/agent/workflow";
import { check } from "@workhub/contracts/errors";
import { chooseFolder, scanFolder } from "@workhub/providers/local";

interface AccountStore {
  get(key: string): unknown;
  put(key: string, value: unknown): void;
}

// Prior versions kept only the current account and the identity on each run.
export function restoreAccounts(
  store: AccountStore & { runs(): { account: Account }[] },
) {
  if (store.get("accounts")) return;
  const byKey = new Map<string, Account>();
  for (const item of [
    store.get("account") as Account | null,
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
export function accounts(store: AccountStore) {
  return ((store.get("accounts") ?? []) as Account[]).map((account) => ({
    key: digest(account),
    account,
  }));
}
export function remember(
  store: AccountStore,
  { provider, host, login, id }: Account,
) {
  const account = { provider, host, login, id };
  store.put("accounts", [
    account,
    ...accounts(store)
      .filter((item) => item.key !== digest(account))
      .map((item) => item.account),
  ]);
}
export async function openFolder(store: AccountStore, demo: boolean) {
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
export async function localProjects(
  store: AccountStore,
  account: Account,
  demo: boolean,
) {
  if (demo)
    return [
      { name: "Demo/web", branch: "main" },
      { name: "Demo/services/api", branch: "develop" },
    ];
  const { repos, skipped } = await scanFolder(
    store.get("folder:" + account.id) as string,
  );
  if (skipped && !repos.length) check(false, "FOLDER");
  if (skipped) repos[0].skipped = skipped;
  return repos;
}
// Other CLIs are discovered by name only. Never run an unsupported adapter.
export async function detectTools() {
  const names = [
    "agy",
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
  dirs.push(join(homedir(), ".local", "bin"));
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
