import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeHost,
  glabEnv,
} from "../packages/providers/src/gitlab/gitlab.ts";
import {
  parseLink,
  Platform,
} from "../packages/providers/src/remote/platform.ts";
import { verifyGitTarget } from "../apps/runner/src/execution/runner.ts";
import {
  runnerClient,
  localTransport,
} from "../apps/runner/src/transport/transport.ts";
import {
  digest,
  draft,
  defaults,
} from "../packages/agent/src/workflow/workflow.mts";
import { LocalRunner } from "../apps/runner/src/execution/runner.ts";
import { tmpdir } from "node:os";
import { gitlabOptions } from "../packages/providers/src/git/gitlab-repository.ts";

test("canonical GitLab HTTPS origins and exact hosts only", () => {
  for (const raw of ["git.example.net", " https://GIT.example.net/ "])
    assert.equal(normalizeHost(raw), "git.example.net");
  for (const raw of [
    "http://git.example.net",
    "https://me:pass@git.example.net",
    "https://git.example.net/other",
    "git.example.net?a=b",
    "git.example.net#x",
    "a..test",
    "--host.net",
    "https://git.example.net:8080",
    "git.example.net\\evil",
    null,
  ])
    assert.throws(() => normalizeHost(raw), /HOST/);
  assert.deepEqual(
    glabEnv({
      PATH: "ok",
      GITLAB_TOKEN: "x",
      CI_JOB_TOKEN: "x",
      GITLAB_ACCESS_TOKEN: "x",
      OAUTH_TOKEN: "x",
      GLAB_TOKEN: "x",
      GL_HOST: "a",
      GITLAB_HOST: "a",
    }),
    { PATH: "ok" },
  );
});
test("GitLab work item and issue share the same scoped identity across nested groups", () => {
  const host = "code.example.org",
    repo = "org/a/b/repo";
  const platform = new Platform("GitLab", host);
  const row = {
    iid: 17,
    title: "task",
    web_url: "https://" + host + "/" + repo + "/-/work_items/17",
  };
  const i = platform.issue(repo, row);
  for (const raw of [i.url, row.web_url])
    assert.deepEqual(parseLink(platform, raw), { repo, number: 17 });
  assert.throws(() =>
    parseLink(
      platform,
      "https://" + host + "/" + repo + "/-/merge_requests/17",
    ),
  );
  assert.throws(() => new Platform("GitLab", "gitlab.com").issue(repo, row));
  assert.throws(() => platform.issue(repo, { ...row, iid: 18 }));
});
test("instance ownership survives transport, clone settings, workflow identity and run filters", async () => {
  const runner = new LocalRunner(tmpdir());
  runner.platform = (provider, host) =>
    Object.assign(new Platform(provider, host), {
      account: async () => ({ provider, host: host!, id: "1", login: "test" }),
    });
  const client = runnerClient(runner.id, localTransport(runner));
  const identities = [];
  for (const host of ["gitlab.com", "git.example.net"]) {
    const account = await client.platform("GitLab", host).account();
    assert.equal(account.host, host);
    const repo = "a/b/c",
      url = "https://" + host + "/" + repo + "/-/issues/3";
    const { project } = draft(
      {
        issue: { repo, url },
        account,
        bots: defaults,
        criteria: ["one"],
        branch: "main",
      },
      tmpdir(),
    );
    assert.equal(
      project.source.remoteUrl,
      "https://" + host + "/" + repo + ".git",
    );
    identities.push([digest(account), project.id]);
    verifyGitTarget(host, repo, project.source.remoteUrl);
    verifyGitTarget(host, repo, "git@" + host + ":" + repo + ".git");
    for (const wrong of [
      "git@other.test:" + repo + ".git",
      "https://" + host + "/other/repo.git",
      "https://user@" + host + "/" + repo + ".git",
    ])
      assert.throws(() => verifyGitTarget(host, repo, wrong));
  }
  for (const k of [0, 1]) assert.notEqual(identities[0][k], identities[1][k]);
});

test("GitLab Git credentials restricted to the exact HTTPS host", () => {
  const remote = "https://company.example/group/sub/repo.git";
  const config = gitlabOptions(remote);
  assert.ok(
    config.includes(
      "credential.https://company.example.helper=!glab auth git-credential",
    ),
  );
  assert.ok(config.includes("http.followRedirects=false"));
  assert.ok(config.includes("url." + remote + ".insteadOf=" + remote));
  for (const bad of [
    "http://company.example/repo",
    "https://user@company.example/repo",
  ])
    assert.throws(() => gitlabOptions(bad));
});

test("Issue cards use list metadata without changing the execution input", async () => {
  for (const gh of [true, false]) {
    const host = gh ? "github.com" : "git.example.org";
    const platform = new Platform(gh ? "GitHub" : "GitLab", host);
    const row = {
      title: "Card",
      ...(gh
        ? {
            number: 9,
            html_url: "https://github.com/a/b/issues/9",
            comments: 2,
          }
        : {
            iid: 9,
            web_url: "https://git.example.org/a/b/-/issues/9",
            user_notes_count: 2,
          }),
      labels: [
        "old",
        { name: "bug", color: gh ? "abc123" : "#abc123" },
        { name: "invalid", color: "url(x)" },
      ],
      assignees: [
        gh
          ? {
              login: "dev",
              avatar_url: "https://avatars.githubusercontent.com/u/1",
            }
          : { username: "dev", avatar_url: "/avatar.png" },
        { username: "qa", avatar_url: "https://name:secret@example.com/path" },
      ],
    };
    platform.api = async (path) => {
      assert.equal(path.includes("with_labels_details=true"), !gh);
      return [row];
    };
    const [issue] = (await platform.list("a/b", 1)).issues;
    assert.deepEqual(issue.users, ["dev", "qa"]);
    assert.deepEqual(issue.avatars, {
      dev: gh
        ? "https://avatars.githubusercontent.com/u/1"
        : "https://git.example.org/avatar.png",
    });
    assert.equal(issue.comments, 2);
    assert.deepEqual(issue.labels, [
      { name: "old" },
      { name: "bug", color: "#abc123" },
      { name: "invalid" },
    ]);
    assert.ok(!("labels" in platform.issue("a/b", row)));
  }
});
