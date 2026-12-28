# Workhub

English · [简体中文](README.zh-CN.md)

Workhub is an issue-centered AI development workspace. FlowAgent autonomously dispatches Bots to investigate, implement and review changes.

You set the acceptance criteria and decide what a run may do. FlowAgent chooses the next Bot from the evidence so far. A local Runner works in an isolated checkout. Each run keeps its own approvals, checks and diff under the original GitHub or GitLab issue.

![Demo board with issues grouped by what needs your attention](docs/images/board-en.png)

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

Choose **Open local folder** to browse independent Git repositories on the Runner machine using the system picker (Zenity on Linux). Workhub saves the directory path locally and scans subfolders, skipping hidden directories, symlinks, node_modules, linked worktrees and submodules. The demo uses sample folders. Remote issues and runs require a platform account.

Select a recent workspace on the welcome screen, or click the account at the bottom of the sidebar to switch accounts or folders. The gear opens **Settings**. Choose **Activity** for run history. Workhub verifies the local CLI identity without storing credentials. For multiple accounts on one host, select the matching identity in the CLI first. Settings also offers system theme sync and an account-specific FlowAgent runtime (Codex or Claude Code). Other detected CLIs are listed for information only.

Read the [security notes](SECURITY.md) first. From the built checkout, run `pnpm start` and open [Workhub](http://127.0.0.1:4317). Sign in locally with `gh` or `glab`, make sure Git can read the repository over HTTPS and sign in to the CLIs used by FlowAgent and the selected Bots. You can choose a self-managed GitLab host on the connection screen.

Confirming a real run allows the configured model to process task and repository context. Local checks can execute repository code. A write approval covers one step in a separate checkout. Runs default to local only. The Acceptance tab exports a standalone HTML report. To publish after verification, configure [trusted checks and delivery scope](docs/runner.md#delivery), select Draft and review the branch and public checklist before starting. This can trigger CI. Workhub does not merge or close issues.

Workhub listens on loopback for one user. The default data directory is `~/.workhub`. Set `WORKHUB_HOME` to change it or `PORT` to change the port. Use one instance per directory. Disconnecting an account leaves its run history and checkouts on disk.

## Explore the code

- [Web app](apps/web) · [HTTP API](apps/server/http.mts) · [Runner](apps/runner) · [Agent dispatch](packages/flowagent/orchestrator.mts)
- [Contributing](CONTRIBUTING.md) · [Product notes in Chinese](docs/PRD-v0.4.md) · [Runner design](docs/runner.md)
- [Flowtory source snapshot](https://github.com/givingwu/flowtory-snapshot) and [what changed here](vendor/flowtory/ORIGIN.md)
- [vue-mfe](https://github.com/givingwu/vue-mfe) and its [example regression check](examples/vue-mfe-8/check.cjs)

Workhub is available under the [MIT license](LICENSE). The [Flowtory notice](vendor/flowtory/LICENSE) is included with the source.
