import { digest } from "@workhub/bots/workflow.mts";
export const same = (a: unknown, b: unknown) => digest(a) === digest(b);
