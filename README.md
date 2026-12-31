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

Open [Factory Map](http://127.0.0.1:4318/#/factory) after connecting GitHub or GitLab. Select a project or open **Live Workspace** to follow issues across stages. Up to four monitors show code changes, built-in browser check frames, and test progress. The caret replays saved diffs and the pointer marks the target measured before each click. The activity strip shows the phase, observed tool calls and time since the last update. Click to expand, switch views, pause playback or step through recent frames. Escape returns to the board. Pausing playback leaves execution running. **Needs You** opens individual approvals and results. The demo uses simulated runs.

Expand a monitor to open **Skills Activity**. Filter automatic loads, active lookups and evidenced use by clicking the counters. Ordinary checkboxes and radio buttons remain visible in previews. Mark sensitive controls or their containers with `data-private` or `data-sensitive`.

Open [the demo](http://127.0.0.1:4318), choose GitHub and find **payments-web #248**. The issue asks the app to remember a selected currency after a refresh. Start a run, review the preview and confirm. When the agent asks to write, approve once. Open **Changes** to inspect the patch.

The demo uses simulated runs and reports. Restart the server to reset it.

## Connect your own repository

Choose **Open local folder** to browse independent Git repositories on the Runner machine using the system picker (Zenity on Linux). Workhub saves the directory path locally and scans subfolders, skipping hidden directories, symlinks, node_modules, linked worktrees and submodules. The demo uses sample folders. Remote issues and runs require a platform account.

Select a recent workspace on the welcome screen, or click the account at the bottom of the sidebar to switch accounts or folders. The gear opens **Settings**. Choose **Activity** for metrics and run history. Workhub verifies the local CLI identity without storing credentials. For multiple accounts on one host, select the matching identity in the CLI first. Settings also offers system theme sync and an account-specific FlowAgent runtime (Codex or Claude Code). Other detected CLIs are listed for information only.

Read the [security notes](SECURITY.md) first. From the built checkout, run `pnpm start` and open [Workhub](http://127.0.0.1:4317). Sign in locally with `gh` or `glab`, make sure Git can read the repository over HTTPS and sign in to the CLIs used by FlowAgent and the selected Bots. You can choose a self-managed GitLab host on the connection screen.

For supported JavaScript, TypeScript, React and Vue projects, choose **Authorize and run**. FlowAgent sends the issue and source snapshot to the configured model, selects up to six existing source files, and generates isolated regression tests. For component tests, install Chromium once with `pnpm exec playwright install chromium`. Workhub mounts the source in an offline browser, clicks the controls and saves before-and-after screenshots. It must reproduce the bug and pass a compatibility check before attempting a fix. Each revision needs fresh checks and independent review. For other projects, [configure trusted checks and scope](docs/runner.md#delivery). Those commands can execute repository code.

After acceptance, Workhub pushes the branch and opens or updates a draft with a public checklist. This may trigger CI. Download the standalone HTML report from Acceptance. Workhub never merges or closes the issue.

Workhub listens on loopback for one user. The default data directory is `~/.workhub`. Set `WORKHUB_HOME` to change it or `PORT` to change the port. Use one instance per directory. Disconnecting an account leaves its run history and checkouts on disk.

New runs automatically archive acceptance reports, including screenshots emitted by [trusted checks](docs/runner.md#visual-acceptance-reports). To view a self-contained frontend-acceptance HTML export, save it as `reports/<Run ID>.html` under the data directory (up to 32 MiB). Refresh the issue’s Acceptance tab to compare screenshots, filter scenarios and inspect retest history. Execution evidence remains available for download. Local attachments do not affect acceptance or draft publication.

## Explore the code

- [Web app](apps/web) · [HTTP API](apps/server/src/routes/http.mts) · [Runner](apps/runner) · [Agent dispatch](packages/agent/src/flowagent/orchestrator.mts)
- [Contributing](CONTRIBUTING.md) · [Product notes in Chinese](docs/PRD-v0.4.md) · [Runner design](docs/runner.md)
- [Flowtory source snapshot](https://github.com/givingwu/flowtory-snapshot) and [what changed here](vendor/flowtory/ORIGIN.md)
- [vue-mfe](https://github.com/givingwu/vue-mfe) and its [example regression check](examples/vue-mfe-8/check.cjs)

Workhub is available under the [MIT license](LICENSE). The [Flowtory notice](vendor/flowtory/LICENSE) is included with the source.
