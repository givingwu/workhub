import { evaluate } from "../../../apps/runner/src/verification/regression.mts";
import type { Example, Task } from "./bank.ts";
export function scenario(examples: Example[]) {
  return {
    test:
      'import {solve} from "src/solve.js"; export default ' +
      JSON.stringify(examples.map(([args]) => args)) +
      ".map(args=>solve(...args))",
    expected: JSON.stringify(examples.map(([, out]) => out)),
    mocks: [],
  };
}
export async function judge(
  task: Task,
  source: string,
  kind: "visible" | "hidden",
) {
  try {
    const result = await evaluate(scenario(task[kind]), (p) =>
      p === "src/solve.js" ? source : undefined,
    );
    return { passed: result.passed, actual: result.actual };
  } catch {
    return { passed: false, actual: "execution error" };
  }
}
