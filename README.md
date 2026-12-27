# Workhub

English · [简体中文](README.zh-CN.md)

Workhub is a local workbench for GitHub and GitLab issues. Pick an issue, review the plan and decide when a coding agent can write to its checkout. Come back to the same issue to read the diff, see which checks ran and find out what still needs a human review.

![Demo board with issues grouped by what needs your attention](docs/images/board.png)

## Try a run

You'll need Git, Node.js 24 and pnpm 12.4.2. The demo works without a GitHub account or model credentials.

```sh
git clone https://github.com/givingwu/workhub.git
cd workhub
pnpm install --frozen-lockfile
pnpm build
pnpm demo
```

Open [the demo](http://127.0.0.1:4318), choose GitHub and find **payments-web #248**. The issue asks the app to remember a selected currency after a refresh. Start a run, review the preview and confirm. When the agent asks to write, approve once. Open **Changes** to inspect the patch.

The demo uses simulated runs and reports. Restart the server to reset it.

## Connect your own repository

Read the [security notes](SECURITY.md) first. From the built checkout, run `pnpm start` and open [Workhub](http://127.0.0.1:4317). Sign in locally with `gh` or `glab`, make sure Git can read the repository over HTTPS and sign in to the Codex CLI. You can choose a self-managed GitLab host on the connection screen.

Confirming a real run allows the configured model to process task and repository context. Local checks can execute repository code. A write approval covers one step in a separate checkout. Workhub leaves pushing, merging and closing the issue to you.

Workhub listens on loopback for one user. The default data directory is `~/.workhub`. Set `WORKHUB_HOME` to change it or `PORT` to change the port. Use one instance per directory. Disconnecting an account leaves its run history and checkouts on disk.

## Explore the code

- [Web app](apps/web) · [HTTP API](apps/server/http.mts) · [Runner](apps/runner) · [Agent dispatch](packages/flowagent/orchestrator.mts)
- [Contributing](CONTRIBUTING.md) · [Product notes in Chinese](docs/PRD-v0.4.md) · [Runner design](docs/runner.md)
- [Flowtory source snapshot](https://github.com/givingwu/flowtory-snapshot) and [what changed here](vendor/flowtory/ORIGIN.md)
- [vue-mfe](https://github.com/givingwu/vue-mfe) and its [example regression check](examples/vue-mfe-8/check.cjs)

Workhub is available under the [MIT license](LICENSE). The [Flowtory notice](vendor/flowtory/LICENSE) is included with the source.
