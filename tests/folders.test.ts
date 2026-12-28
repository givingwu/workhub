import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  realpath,
  mkdir,
  writeFile,
  symlink,
  rm,
} from "node:fs/promises";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";
import { scanFolder } from "../packages/providers/src/local/folders.ts";
import { exec, Platform } from "../packages/providers/src/remote/platform.ts";
import {
  accounts,
  remember,
  restoreAccounts,
} from "../apps/server/src/services/workspaces.ts";

test("discover independent repositories but skip hidden trees, linked checkouts and dependencies", async (t) => {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "workhub-folders-")),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.deepEqual((await scanFolder(root)).repos, []);
  const sub = join(root, "team", "app");
  await mkdir(sub, { recursive: true });
  for (const cwd of [root, sub])
    await exec("git", ["init", "-b", "test"], { cwd });
  for (const path of [
    ".hidden",
    ".worktrees/checkout",
    "node_modules/vendor",
  ]) {
    const dir = join(root, path);
    await mkdir(dir, { recursive: true });
    await exec("git", ["init", "-b", "test"], { cwd: dir });
  }
  const link = join(root, "linked");
  await mkdir(link);
  await writeFile(join(link, ".git"), "gitdir: ../other");
  await symlink(root, join(sub, "cycle"), "junction");
  await symlink(join(root, ".git", "HEAD"), join(sub, "logo.png"));
  const { repos } = await scanFolder(root);
  assert.deepEqual(
    repos.map((r) => r.name),
    [basename(root), basename(root) + "/team/app"],
  );
  assert.equal(repos[1].branch, "test");
  assert.equal(repos[1].icon, undefined);
  await assert.rejects(scanFolder(join(sub, "cycle")), /FOLDER/);
});
test("provider project avatars support relative HTTPS URLs and reject unsafe sources", async () => {
  const p = new Platform("GitLab", "gitlab.com");
  p.api = async () =>
    [
      "/uploads/icon.png",
      "javascript:alert(1)",
      "https://me:secret@example.com/icon",
      null,
    ].map((avatar_url, i) => ({
      avatar_url,
      path_with_namespace: "team/" + i,
    }));
  assert.deepEqual(await p.projects(1), [
    { name: "team/0", icon: "https://gitlab.com/uploads/icon.png" },
    "team/1",
    "team/2",
    "team/3",
  ]);
});
test("recent accounts keep identities separate across hosts", () => {
  const values = new Map<string, unknown>();
  const first = {
    provider: "GitLab",
    host: "one.example",
    id: "1",
    login: "demo",
  };
  const store = {
    get: values.get.bind(values),
    put: values.set.bind(values),
    runs: () => [
      { account: { ...first, extra: "ignored" } },
      { account: first },
    ],
  };
  restoreAccounts(store);
  assert.deepEqual(
    accounts(store).map((i) => i.account),
    [first],
  );
  remember(store, first);
  remember(store, { ...first, host: "two.example" });
  remember(store, first);
  assert.deepEqual(
    accounts(store).map((i) => i.account.host),
    ["one.example", "two.example"],
  );
});
