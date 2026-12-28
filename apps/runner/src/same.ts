import { digest } from "@workhub/bots/workflow";
export const same = (a: unknown, b: unknown) => digest(a) === digest(b);
