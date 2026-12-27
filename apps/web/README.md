# Web app

For an example, follow [the issue route](src/routes/issues.$number.tsx) into [Detail](src/modules/issues/pages/Detail). Hovering a link can preload the route chunk and issue data. The loader and the page share query options, so navigating to a prefetched issue reuses the request. Only explicit actions should start a run or approve a write.

- Keep URL parsing, preloading and page selection in [routes](src/routes). TanStack generates the route tree during the build and `pnpm typecheck`.
- Put pages and their private components under [modules](src/modules). A React component lives in a PascalCase directory with an `index.tsx` entry. Keep hooks beside the feature that owns their lifecycle, as in [issue batches](src/modules/issues/hooks/issue-batches.hook.ts).
- Use `@/` for shared web code. Keep shared components in [components](src/components), session and request handling in [services](src/services), and shared status and error text in [locales](src/locales).
- Derive display state from query results. Key local forms by the object being edited. Keep external subscriptions in effects with cleanup.

Run commands from the repository root. [Route tests](../../tests/routes.mjs) exercise parallel requests, cache reuse, errors and navigation away from a slow response.
