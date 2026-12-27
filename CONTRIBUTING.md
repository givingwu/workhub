# Contributing to Workhub

Start with the [demo](README.md#try-a-run). For a UI change, reproduce it there so reviewers can follow along without sharing accounts or code. Rebuild with `pnpm build` after editing the web app. The server serves the built files.

## Before opening a pull request

```sh
pnpm check
pnpm exec playwright install chromium
pnpm test:browser
```

The first command checks formatting, lint, types and automated tests. The browser suite builds the app and starts temporary demo servers. Screenshots go to `outputs/acceptance/` and route recordings to `outputs/routes/`. Review them before sharing. Keep credentials, local history and real patches out of bug reports.

Run `pnpm format` to apply Oxfmt. Oxlint treats warnings as failures. Lefthook checks staged files on commit and runs `pnpm check` before push. If your checkout has no hooks, run `pnpm hooks:install`.

## Where to make a change

- **Web** — [Frontend guide](apps/web/README.md). Generated routes stay out of Git.
- **API** — Define inputs and public responses in [contracts](packages/contracts/api.mts), register the Hono route in [http.mts](apps/server/http.mts), then bind the inferred client and response schema in [WorkhubApi.service.ts](apps/web/src/services/WorkhubApi.service.ts). Add a protocol test and a type test for invalid calls.
- **Execution** — [FlowAgent](packages/flowagent) chooses the next action. [Runner](apps/runner) manages the checkout and execution. Include a regression test for stale approvals or interrupted work when changing write behavior.

Keep changes focused. Explain what a user can now do, which checks you ran and any limits. Use a disposable repository for live experiments. See the [security policy](SECURITY.md) for private reports.
