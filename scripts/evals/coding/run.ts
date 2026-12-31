import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { bank } from "./bank.ts";
import { live, model, usage } from "./model.ts";
import { trial } from "./trial.ts";
const [flag, ...ids] = process.argv.slice(2);
if (
  flag !== "--live" ||
  !ids.length ||
  ids.some((id) => !bank.some((t) => t.id === id)) ||
  new Set(ids).size !== ids.length
)
  throw Error(
    "Use --live followed by unique task IDs: " +
      bank.map((t) => t.id).join(" "),
  );
const dir = join(
  "outputs",
  "coding",
  new Date().toISOString().replaceAll(":", "-"),
);
await mkdir(dir, { recursive: true });
console.log(dir);
const revision = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
  encoding: "utf8",
}).trim();
for (const id of ids) {
  const t = bank.find((t) => t.id === id)!;
  const arms = ["direct", "flow"] as const;
  for (const arm of bank.indexOf(t) % 2 ? [...arms].reverse() : arms) {
    const stats = usage(),
      start = Date.now();
    console.log(id, arm);
    try {
      const result = await trial(t, arm, live(stats));
      const row = {
        id,
        level: t.level,
        arm,
        revision,
        model,
        effort: "low",
        stats,
        ms: Date.now() - start,
        ...result,
      };
      await writeFile(
        join(dir, id + "-" + arm + ".json"),
        JSON.stringify(row, null, 2),
      );
      console.log(JSON.stringify(row));
    } catch (error) {
      console.error(String(error).slice(0, 160));
      await writeFile(
        join(dir, id + "-" + arm + ".json"),
        JSON.stringify({ id, arm, stats, error: true }),
      );
      process.exitCode = 1;
    }
  }
}
