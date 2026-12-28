import { AsyncLocalStorage } from "node:async_hooks";
import { Repository } from "./repository.mts";
import { check, exec } from "../platform.ts";

type PreviewProject = import("@workhub/contracts/contracts.mts").ProjectDef;

// Match the whole URL so a global HTTPS-to-SSH shorthand cannot silently
// switch the transport used by glab. Scope the credential helper to this host.
export function instanceGitOptions(remote: string, provider: string) {
  check(["GitHub", "GitLab"].includes(provider), "GIT");
  const url = new URL(remote);
  check(
    url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.href === remote,
    "GIT",
  );
  return [
    "-c",
    "url." + remote + ".insteadOf=" + remote,
    "-c",
    "http.followRedirects=false",
    "-c",
    "credential.helper=",
    "-c",
    "credential.https://" +
      url.host +
      ".helper=!" +
      (provider === "GitHub" ? "gh" : "glab") +
      " auth git-credential",
    "-c",
    "credential.interactive=false",
  ];
}
export const gitlabOptions = (remote: string) =>
  instanceGitOptions(remote, "GitLab");
const sources = new AsyncLocalStorage<
  Extract<PreviewProject["source"], { kind: "remote" }> | undefined
>();
export class InstanceRepository extends Repository {
  constructor(
    root: string,
    processes: ConstructorParameters<typeof Repository>[1],
  ) {
    super(root, {
      async run(owner, argv, options) {
        const source = sources.getStore();
        const remote = source?.remoteUrl;
        if (
          remote &&
          owner === "preview" &&
          argv[0] === "git" &&
          (argv.includes("clone") || argv.includes("fetch"))
        ) {
          const config = instanceGitOptions(
            remote,
            source.provider === "github" ? "GitHub" : "GitLab",
          );
          const where = argv.indexOf("-C");
          const cwd = where >= 0 ? argv[where + 1] : options.cwd;
          const target = argv.includes("fetch") ? "origin" : argv.at(-2);
          check(target, "GIT");
          const actual = await exec(
            "git",
            [...config, "ls-remote", "--get-url", target],
            { cwd },
          );
          check(actual.trim() === remote, "GIT");
          argv = ["git", ...config, ...argv.slice(1)];
        }
        return processes.run(owner, argv, options);
      },
    });
  }
  preview(project: PreviewProject) {
    const source = project.source;
    return sources.run(
      source.kind === "remote" &&
        (source.provider === "gitlab" ||
          (source.provider === "github" &&
            !source.remoteUrl?.startsWith("https://github.com/"))) &&
        source.remoteUrl?.startsWith("https://")
        ? source
        : undefined,
      () => super.preview(project),
    );
  }
}
