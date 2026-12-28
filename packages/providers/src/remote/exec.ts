import { execFile } from "node:child_process";
import { promisify } from "node:util";
export const exec = async (
  file: string,
  args: string[],
  opts: import("node:child_process").ExecFileOptionsWithStringEncoding = {},
) =>
  (
    await promisify(execFile)(file, args, {
      timeout: 25000,
      maxBuffer: 8_000_000,
      ...opts,
    })
  ).stdout;
