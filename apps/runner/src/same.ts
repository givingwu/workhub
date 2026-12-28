import { digest } from "@workhub/agent/workflow";
export const same = (a: unknown, b: unknown) => digest(a) === digest(b);
