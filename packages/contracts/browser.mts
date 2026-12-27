import * as z from "zod/mini";
if (typeof window !== "undefined") z.config({ jitless: true });
export const routeSearch = z.partial(
  z.object({
    list: z.string(),
    all: z.string(),
    repo: z.string(),
    issue: z.string().check(z.regex(/^\d+$/)),
    view: z.string(),
    tab: z.string(),
    run: z.string(),
    from: z.string(),
    start: z.string(),
  }),
);
export const runEvent = z.object({
  type: z.string(),
  step: z.string(),
  seq: z.int(),
});
