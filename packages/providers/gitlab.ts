import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { join } from "node:path";
import { check } from "@workhub/contracts/errors.ts";

export function normalizeHost(input: unknown) {
  check(typeof input === "string", "HOST");
  const value = input
    .trim()
    .replace(/^https:\/\//i, "")
    .replace(/\/$/, "")
    .toLowerCase();
  check(
    value.length <= 253 &&
      value.includes(".") &&
      value
        .split(".")
        .every((label) =>
          /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
        ) &&
      /[a-z]/.test(value.split(".").at(-1)!),
    "HOST",
  );
  return value;
}
// Only use glab's credentials for the selected host, never a process-wide token.
export function glabEnv(env = process.env) {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([k]) =>
        !/^(?:GH_TOKEN|GITHUB_TOKEN|GH_ENTERPRISE_TOKEN|GITHUB_ENTERPRISE_TOKEN|GH_HOST|GH_REPO|GITLAB_TOKEN|GITLAB_ACCESS_TOKEN|GLAB_TOKEN|OAUTH_TOKEN|CI_JOB_TOKEN|PRIVATE_TOKEN|GITLAB_HOST|GL_HOST|GITLAB_API_HOST|GITLAB_API_PROTOCOL|CI_SERVER_HOST|CI_SERVER_URL|CI_API_V4_URL)$/i.test(
          k,
        ),
    ),
  );
}
const run = promisify(execFile);
async function cli(args: string[]) {
  const { stdout } = await run("glab", args, {
    env: glabEnv(),
    timeout: 6500,
    cwd: homedir(),
  });
  return stdout.trim();
}
export async function validateInstance(host: string) {
  const [api, scheme, user] = await Promise.all(
    ["api_host", "api_protocol", "user"].map((k) =>
      cli(["config", "get", k, "--host", host]).catch(() => ""),
    ),
  );
  check(
    (!api || api.toLowerCase() === host) && scheme === "https" && user,
    "GITLAB_AUTH",
  );
}
// Enumerate only host keys, without importing glab credentials into the service.
async function configuredHosts() {
  const dir =
    process.env.GLAB_CONFIG_DIR ||
    join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "glab-cli");
  const paths = [
    join(dir, "config.yml"),
    join(homedir(), "Library/Application Support/glab-cli/config.yml"),
  ];
  const keys = await Promise.all(
    paths.map(async (path) => {
      try {
        return (
          await run("awk", [
            `/^hosts:/ {inside=1;next} /^[^[:space:]]/ {inside=0} inside && /^[[:space:]]+[A-Za-z0-9.-]+:[[:space:]]*$/ && /[.]/ {sub(/^[[:space:]]+/,"");sub(/:[[:space:]]*$/,"");print}`,
            path,
          ])
        ).stdout.split("\n");
      } catch {
        return [];
      }
    }),
  );
  return [
    process.env.WORKHUB_GITLAB_HOST,
    await cli(["config", "get", "host"]).catch(() => ""),
    ...keys.flat(),
    "gitlab.com",
  ];
}
export async function instances() {
  const hosts = new Set<string>();
  for (const value of await configuredHosts()) {
    try {
      hosts.add(normalizeHost(value));
    } catch {}
  }
  const results = await Promise.all(
    [...hosts].map(async (host) => {
      try {
        await validateInstance(host);
        const ok = await cli([
          "auth",
          "status",
          "--hostname",
          host,
          "-F",
          "json",
          "--jq",
          '.hosts[] | select(.state=="success" and .api_protocol=="https") | .host',
        ]);
        return ok === host ? host : null;
      } catch {
        return null;
      }
    }),
  );
  return results.filter((host) => host !== null);
}
