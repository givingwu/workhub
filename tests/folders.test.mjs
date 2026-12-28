import test from "node:test";
import assert from "node:assert/strict";
import { Platform } from "../packages/providers/platform.mjs";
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
