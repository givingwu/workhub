import type { RegisteredRouter } from "@tanstack/react-router";

// Compile-only checks against the generated route tree.
export function checkDestinations(router: RegisteredRouter) {
  router.navigate({
    to: "/issues/$number",
    params: { number: "248" },
    search: { repo: "sample/payments-web" },
  });
  // @ts-expect-error Detail URLs require an issue number.
  router.navigate({ to: "/issues/$number" });
  // @ts-expect-error Routes must exist in src/routes.
  router.navigate({ to: "/missing-page" });
  // @ts-expect-error Repository names must be strings.
  router.navigate({ to: "/", search: { repo: 42 } });
}
