import { test } from "node:test";
import assert from "node:assert/strict";
import { Platform } from "../packages/providers/src/remote/platform.ts";
import { glabEnv } from "../packages/providers/src/gitlab/gitlab.ts";
import { instanceGitOptions } from "../packages/providers/src/git/gitlab-repository.ts";
import { draftAdapter } from "../packages/providers/src/remote/drafts.ts";
import {
  writeDraft,
  requestFor,
} from "../apps/runner/src/delivery/delivery.ts";

for (const provider of ["GitHub", "GitLab"]) {
  const gh = provider === "GitHub";
  const host = gh ? "github.example.net" : "gitlab.example.net";
  const repo = gh ? "team/app" : "team/group/app";
  const account = { provider, host, login: "developer" };
  const adapter = draftAdapter(provider);
  const endpoint = gh
    ? "repos/team/app/pulls"
    : "projects/team%2Fgroup%2Fapp/merge_requests";
  const url =
    "https://" + host + "/" + repo + (gh ? "/pull/7" : "/-/merge_requests/7");
  const run = {
    issue: { repo, number: 42 },
    account,
    branch: "main",
    base: "base",
    publication: {
      branch: "workhub/issue-42",
      title: "fix(view): update view",
    },
    scope: "View",
    id: "run",
    acceptancePlan: [{ expected: "works" }],
  };
  test(
    provider +
      " selected origin scopes API, git credentials and push permission",
    () => {
      const platform = new Platform(provider, "https://" + host + "/");
      assert.equal(platform.host, host);
      assert.equal(platform.path(repo) + adapter.collection, endpoint);
      const opts = instanceGitOptions(
        "https://" + host + "/" + repo + ".git",
        provider,
      );
      assert.ok(
        opts.includes(
          "credential.https://" +
            host +
            ".helper=!" +
            (gh ? "gh" : "glab") +
            " auth git-credential",
        ),
      );
      assert.ok(!adapter.writable({}));
      assert.ok(
        adapter.writable({
          permissions: gh
            ? { push: true }
            : { group_access: { access_level: 30 } },
        }),
      );
    },
  );
  for (const updating of [false, true])
    test(
      provider +
        (updating ? " update" : " create") +
        " followed by independent readback",
      async () => {
        const prior = { ...run, id: "old", delivery: { url, commit: "base" } };
        const r = updating
          ? {
              ...run,
              previousRun: "old",
              publication: { ...run.publication, previous: url },
            }
          : run;
        const service = {
          get: (key: string) => (key === "account" ? account : prior),
        };
        let mutations = 0,
          reads = 0,
          wrong = false,
          changedTitle = false;
        const platform = {
          account: async () => account,
          async api(path: string, mutation?: Parameters<Platform["api"]>[1]) {
            assert.equal(path, endpoint + (mutation && !updating ? "" : "/7"));
            if (mutation) {
              mutations++;
              assert.equal(
                mutation.method,
                updating ? (gh ? "PATCH" : "PUT") : "POST",
              );
              if (updating)
                assert.deepEqual(Object.keys(mutation.fields), [
                  "title",
                  gh ? "body" : "description",
                ]);
              else if (gh) assert.equal(mutation.fields.draft, true);
              assert.equal(
                mutation.fields.title,
                (gh ? "" : "Draft: ") + "fix(view): update view",
              );
              return gh
                ? { number: 7, html_url: url }
                : { iid: 7, web_url: url };
            }
            reads++;
            const fields = mutations
              ? requestFor(r, "new")
              : requestFor(prior, "base");
            const sha = wrong ? "other" : "new";
            return gh
              ? {
                  title: changedTitle ? "Edited elsewhere" : fields.title,
                  number: 7,
                  html_url: url,
                  state: "open",
                  draft: true,
                  head: {
                    ref: r.publication.branch,
                    repo: { full_name: repo },
                    sha,
                  },
                  base: { ref: "main" },
                  user: account,
                  body: fields.body,
                }
              : {
                  title: changedTitle ? "Edited elsewhere" : fields.title,
                  iid: 7,
                  web_url: url,
                  state: "opened",
                  draft: true,
                  source_branch: r.publication.branch,
                  target_branch: "main",
                  source_project_id: 2,
                  target_project_id: 2,
                  author: { username: account.login },
                  description: fields.description,
                  sha,
                };
          },
        };
        const invoke = () =>
          writeDraft(service, r, "new", { platform, adapter, endpoint });
        assert.equal(await invoke(), url);
        assert.equal(mutations, 1);
        assert.equal(reads, updating ? 2 : 1);
        changedTitle = true;
        mutations = 0;
        await assert.rejects(invoke(), updating ? /STALE/ : /REMOTE/);
        assert.equal(mutations, updating ? 0 : 1);
        changedTitle = false;
        wrong = true;
        mutations = 0;
        await assert.rejects(invoke(), /STALE/);
        assert.equal(mutations, updating ? 0 : 1);
      },
    );
}
test("credentials cannot fall back to a global token", () => {
  assert.deepEqual(
    glabEnv({
      GH_TOKEN: "x",
      GH_ENTERPRISE_TOKEN: "x",
      GITHUB_ENTERPRISE_TOKEN: "x",
      GH_HOST: "x",
      GITHUB_TOKEN: "x",
      GITLAB_TOKEN: "x",
      PATH: "ok",
    }),
    { PATH: "ok" },
  );
  assert.throws(() => draftAdapter("Other"), /INVALID/);
});
