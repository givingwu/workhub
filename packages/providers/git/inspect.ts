import {
  PackageScripts,
  ProjectScripts,
} from "@workhub/contracts/project-scripts.mts";
import type { Preview } from "./repository.mts";
type ReadGit = (owner: string, args: string[]) => Promise<string>;
// Read indicators from the pinned tree, never run repository scripts or follow checkout symlinks.
export async function inspectStack(
  git: ReadGit,
  repoRoot: string,
  base: string,
) {
  const manifests = [
    "package.json",
    "tsconfig.json",
    "pom.xml",
    "go.mod",
    "Cargo.toml",
    "pyproject.toml",
    "requirements.txt",
    "build.gradle",
    "build.gradle.kts",
    "Gemfile",
    "composer.json",
  ];
  const names = new Set(
    (
      await git("stack", [
        "-C",
        repoRoot,
        "ls-tree",
        "--name-only",
        base,
        "--",
        ...manifests,
      ])
    ).split("\n"),
  );
  const indicators = manifests.filter((name) => names.has(name));
  if (names.has("package.json")) {
    const size = Number(
      await git("stack", [
        "-C",
        repoRoot,
        "cat-file",
        "-s",
        base + ":package.json",
      ]),
    );
    if (size <= 262144) {
      const raw = await git("stack", [
        "-C",
        repoRoot,
        "show",
        base + ":package.json",
      ]);
      try {
        const pkg = JSON.parse(raw);
        for (const name of [
          "vue",
          "vue-router",
          "react",
          "next",
          "express",
          "koa",
          "fastify",
          "hono",
          "typescript",
          "@angular/core",
          "on-headers",
          "on-finished",
        ]) {
          if (
            ["dependencies", "devDependencies", "peerDependencies"].some(
              (group) => Object.hasOwn(pkg?.[group] ?? {}, name),
            )
          )
            indicators.push(name);
        }
      } catch {
        /* Invalid manifests still count as a file indicator. */
      }
    }
  }
  return indicators;
}
export async function inspectScripts(
  git: ReadGit,
  preview: Pick<Preview, "baseCommit" | "repoRoot">,
) {
  const files = await git("scripts", [
    "-C",
    preview.repoRoot,
    "ls-tree",
    "--name-only",
    preview.baseCommit,
    "--",
    "package.json",
  ]);
  if (!files.trim()) return ProjectScripts.parse({ scripts: [] });
  const manifest = PackageScripts.parse(
    JSON.parse(
      await git("scripts", [
        "-C",
        preview.repoRoot,
        "show",
        preview.baseCommit + ":package.json",
      ]),
    ),
  );
  const declared = manifest.packageManager?.split("@")[0];
  let manager = ["npm", "pnpm", "yarn", "bun"].includes(declared || "")
    ? declared!
    : "npm";
  if (!declared) {
    const locks = await git("scripts", [
      "-C",
      preview.repoRoot,
      "ls-tree",
      "--name-only",
      preview.baseCommit,
      "--",
      "pnpm-lock.yaml",
      "yarn.lock",
      "bun.lock",
      "bun.lockb",
    ]);
    if (locks.includes("pnpm-lock.yaml")) manager = "pnpm";
    else if (locks.includes("yarn.lock")) manager = "yarn";
    else if (locks.includes("bun.lock")) manager = "bun";
  }
  return ProjectScripts.parse({
    scripts: Object.keys(manifest.scripts).map((name) => ({
      name,
      command: [manager, "run", name],
      selected: /(^|[:._-])tests?($|[:._-])/i.test(name),
    })),
  });
}
