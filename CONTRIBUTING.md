# Contributing to Workhub

Start with the [demo](README.md#try-a-run). For a UI change, reproduce it there so reviewers can follow along without sharing accounts or code. Rebuild with `pnpm build` after editing the web app. The server serves the built files.

## Before opening a pull request

```sh
pnpm check
pnpm exec playwright install chromium
pnpm test:browser
```

The first command checks formatting, lint, workspace boundaries, types and automated tests. The browser suite builds the app and starts temporary demo servers. Screenshots go to `outputs/acceptance/` and route recordings to `outputs/routes/`. Review them before sharing. Keep credentials, local history and real patches out of bug reports.

Run `pnpm format` to apply Oxfmt. Oxlint treats warnings as failures. Lefthook checks staged files on commit and runs `pnpm check` before push. If your checkout has no hooks, run `pnpm hooks:install`.

## TypeScript and module boundaries

Use TypeScript for source, scripts, configuration and tests. Node 24 runs the server and scripts directly. Use explicit file extensions in imports, `import type` for types and erasable syntax. Keep the existing `.mts` entry points. Use `.ts` for new ESM modules and `.tsx` for React components. The repository checks both test suites with strict TypeScript.

- Keep pages, components, hooks, services and translations with their feature in `apps/web/src/modules`. Follow the router's file conventions in `src/routes`. Move code into shared folders when a second feature needs it.
- Compose concrete adapters in [bootstrap.ts](apps/server/src/bootstrap/bootstrap.ts). Keep request validation in HTTP contracts and account checks in [service.ts](apps/server/src/services/service.ts). Importing the dispatcher must not open a database or start a server.
- Depend on the smallest interface a caller needs. Keep run projection independent of storage. Add provider-specific behavior behind [DraftAdapter](packages/providers/src/remote/drafts.ts). Keep legacy plan reconstruction independent of live runtime availability.
- Place package tests beside the implementation. Vitest discovers `packages/**/*.test.mts` and `tests/**/*.test.mts`. Node runs `tests/*.test.ts`. Use `tests/fixtures` for shared test builders.
- Implement checkout and Git inspection in [the Git provider](packages/providers/git). Runner code imports these modules via `@workhub/providers/git/`. Keep publication policy and approval checks in Runner.

### Workspace dependencies

Run `pnpm check:architecture` for a fast check. Each workspace owns its `src` directory. Expose stable subpaths through explicit `package.json` exports. Import other workspaces through these subpaths and declare each dependency in the consuming manifest.

| Consumer                            | Allowed internal dependencies                                    |
| ----------------------------------- | ---------------------------------------------------------------- |
| Web                                 | Contracts and the type-only `@workhub/server/api` Hono interface |
| Server                              | Runner, Agent, Providers, Contracts                              |
| Runner                              | Agent, Providers, Runtime, Database, Contracts                   |
| Agent, Providers, Runtime, Database | Contracts                                                        |
| Contracts                           | None                                                             |

The [architecture check](scripts/architecture.ts) validates manifests and source imports, including literal dynamic imports. It rejects workspace cycles and eager module cycles. Type-only edges and lazy imports do not initialize modules, so they are excluded from the eager cycle check. Keep integration tests in `tests/` where they can exercise internal modules.

## Where to make a change

- **Web** — [Frontend guide](apps/web/README.md). Generated routes stay out of Git.
- **API** — Define inputs and public responses in [contracts](packages/contracts/src/api/api.mts), register the Hono route in [http.mts](apps/server/src/routes/http.mts), then bind the inferred client and response schema in [WorkhubApi.service.ts](apps/web/src/services/WorkhubApi.service.ts). Add a protocol test and a type test for invalid calls.
- **Execution** — [FlowAgent](packages/agent/src/flowagent) chooses the next action. [Runner](apps/runner) manages the checkout and execution. Include a regression test for stale approvals or interrupted work when changing write behavior.

Keep changes focused. Explain what a user can now do, which checks you ran and any limits. Use a disposable repository for live experiments. See the [security policy](SECURITY.md) for private reports.

## Commits and release notes

Before your first commit in a new clone, run `git var GIT_AUTHOR_IDENT` and `git var GIT_COMMITTER_IDENT`. Both names and email addresses will be public. GitHub [matches commits by email](https://docs.github.com/en/pull-requests/how-tos/commit-changes/troubleshooting-commits). To keep your personal address private, copy your GitHub `noreply` address from [email settings](https://github.com/settings/emails) and set it for this clone.

```sh
git config --local user.name "Your name"
git config --local user.email "YOUR_GITHUB_NOREPLY_ADDRESS"
```

Use Conventional Commits, for example `feat(issues): export acceptance reports` or `fix(runner): stop on a stale draft`. Lefthook runs Commitlint on the actual commit message. Run `pnpm hooks:install` after pulling hook changes. CI checks the commit range on pull requests and pushes to main.

1. Run `pnpm changeset` for a user-facing change. Choose the workspaces you touched and describe the effect on users. For an internal change with no release impact, use `pnpm changeset --empty`.
2. Stage the generated Markdown file with your code. Run `pnpm release:status` to compare with `origin/main`. On a feature branch, include the changeset in the same pull request as the code.
3. When the maintainer decides to cut a release, run `pnpm release:version` on a clean release branch. Review the generated changelogs, versions and lockfile. Run `pnpm check` and `pnpm test:browser`. Include an empty changeset for the version-only PR after consuming the pending notes.

The private workspaces share one version because the web app, API and Runner ship together. The initial 0.0.0 is a placeholder. Versioning changes files locally. Publishing to npm, creating tags and posting a GitHub Release are separate maintainer actions.
