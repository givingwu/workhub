// A per-attempt MCP capability gateway. CLI agents receive only this server.
import { appendFileSync, existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

export function createGatewayPolicy(
  root: string,
  config: { writeFiles?: string[]; trace: string },
) {
  function pathOf(input: string, write = false) {
    const target = resolve(root, input);
    if (target !== root && !target.startsWith(root + sep))
      throw Error("Path outside the run checkout");
    const rel = relative(root, target);
    if (
      rel.split(sep).some((s) => [".git", ".codex", ".claude"].includes(s)) ||
      /(^|\/)\.env($|\.(?!example$|sample$))/.test(rel)
    )
      throw Error("Sensitive path is not available to the agent");
    if (write && config.writeFiles) {
      if (!config.writeFiles.includes(rel) || input !== rel)
        throw Error("File outside the authorized run scope");
      for (let item = target; item !== root; item = dirname(item)) {
        const stat = lstatSync(item, { throwIfNoEntry: false });
        if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink > 1))
          throw Error("Linked paths cannot be written");
      }
    }
    let parent = dirname(target);
    if (write) {
      while (!existsSync(parent)) parent = dirname(parent);
    }
    const checked = realpathSync(
      write && !existsSync(target) ? parent : target,
    );
    if (checked !== root && !checked.startsWith(root + sep))
      throw Error("Symlink leaves the checkout");
    return target;
  }
  async function traced(
    name: string,
    args: unknown,
    fn: () => unknown | Promise<unknown>,
    excerpts?: readonly string[],
  ) {
    const start = Date.now();
    try {
      const value = await fn();
      appendFileSync(
        config.trace,
        JSON.stringify({
          type: "tool.called",
          name,
          args,
          durationMs: Date.now() - start,
          status: "succeeded",
          excerpts: excerpts?.length ? excerpts : undefined,
          at: new Date().toISOString(),
        }) + "\n",
        { mode: 0o600 },
      );
      return {
        content: [
          {
            type: "text" as const,
            text: typeof value === "string" ? value : JSON.stringify(value),
          },
        ],
      };
    } catch (e) {
      appendFileSync(
        config.trace,
        JSON.stringify({
          type: "tool.called",
          name,
          args,
          status: "failed",
          error: (e as Error).message,
          at: new Date().toISOString(),
        }) + "\n",
      );
      return {
        isError: true,
        content: [{ type: "text" as const, text: (e as Error).message }],
      };
    }
  }
  return { pathOf, traced };
}
