import { glabEnv, normalizeHost, validateInstance } from "./gitlab.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { check, PublicError } from "@workhub/contracts/errors.ts";

interface RemoteProject {
  full_name: string;
  path_with_namespace: string;
  avatar_url?: string;
  icon_url?: string;
  node_id?: string;
}
interface RemoteIssue {
  pull_request?: unknown;
  title: string;
  iid?: number;
  number?: number;
  html_url?: string;
  web_url?: string;
  body?: string;
  description?: string;
  state?: string;
  assignees?: Array<{ login?: string; username: string }>;
}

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

export { check, PublicError };
export function project(path: unknown, provider: string) {
  check(
    typeof path === "string" &&
      path.length < 400 &&
      path
        .split("/")
        .every((s) => /^[\w.][\w.-]*$/.test(s) && ![".", ".."].includes(s)) &&
      path.includes("/") &&
      (provider !== "GitHub" || path.split("/").length === 2),
    "LINK",
  );
  return path;
}
export function parseLink(
  account: { provider: string; host: string },
  raw: string,
) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    check(false, "LINK");
  }
  check(
    url.protocol === "https:" &&
      url.host === account.host &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash,
    "LINK",
  );
  const gitlab = account.provider === "GitLab";
  const match = url.pathname
    .replace(/\/$/, "")
    .match(
      gitlab
        ? /^\/(.+?)\/-\/(?:issues|work_items)(?:\/(\d+))?$/
        : /^\/([^/]+\/[^/]+)\/issues(?:\/(\d+))?$/,
    );
  if (gitlab && !match) check(!url.pathname.includes("/-/"), "LINK");
  return {
    repo: project(
      match?.[1] ||
        url.pathname
          .slice(1)
          .replace(/\/$/, "")
          .replace(/\.git$/, ""),
      account.provider,
    ),
    number: Number(match?.[2] || 0),
  };
}
export class Platform {
  readonly provider: string;
  readonly host: string;
  readonly gh: boolean;
  constructor(provider: string, host?: string) {
    check(["GitHub", "GitLab"].includes(provider));
    this.provider = provider;
    this.gh = provider === "GitHub";
    this.host = normalizeHost(host ?? (this.gh ? "github.com" : "gitlab.com"));
    check(/^[a-z0-9.-]+$/.test(this.host));
  }
  async api(path: string) {
    try {
      return JSON.parse(
        await exec(
          this.gh ? "gh" : "glab",
          ["api", "--hostname", this.host, path],
          { env: glabEnv() },
        ),
      );
    } catch {
      throw new PublicError(path === "user" ? "AUTH" : "ACCESS");
    }
  }
  async account(includeAvatar = false) {
    if (!this.gh) await validateInstance(this.host);
    const u: {
      id: string | number;
      login?: string;
      username?: string;
      avatar_url?: string;
    } = await this.api("user");
    const login = u.login || u.username;
    check(u.id && login, "AUTH");
    let avatarUrl = null;
    if (includeAvatar && u.avatar_url) {
      const base = "https://" + this.host;
      if (URL.canParse(u.avatar_url, base)) {
        const url = new URL(u.avatar_url, base);
        if (url.protocol === "https:" && !url.username && !url.password)
          avatarUrl = url.href;
      }
    }
    return {
      ...(includeAvatar ? { avatarUrl } : {}),
      provider: this.provider,
      host: this.host,
      login,
      id: String(u.id),
    };
  }
  async projects(page: number) {
    const rows: RemoteProject[] = await this.api(
      (this.gh
        ? "user/repos?sort=updated"
        : "projects?membership=true&order_by=last_activity_at") +
        "&per_page=20&page=" +
        page,
    );
    const projects = rows.map((r) => ({
      name: r.full_name || r.path_with_namespace,
      icon: r.avatar_url ?? r.icon_url,
    }));
    // GitHub exposes custom repository previews only through GraphQL.
    if (
      this.gh &&
      rows.length &&
      rows.every((r) => /^[a-zA-Z0-9_=-]+$/.test(r.node_id ?? ""))
    ) {
      const query = `query { nodes(ids: ${JSON.stringify(rows.map((r) => r.node_id))}) { ... on Repository { nameWithOwner usesCustomOpenGraphImage openGraphImageUrl } } }`;
      const result = await exec(
        "gh",
        ["api", "--hostname", this.host, "graphql", "-f", "query=" + query],
        { env: glabEnv(), timeout: 4000 },
      )
        .then(JSON.parse)
        .catch(() => null);
      for (const item of result?.data?.nodes ?? []) {
        const repo = projects.find((p) => p.name === item?.nameWithOwner);
        if (repo && item.usesCustomOpenGraphImage)
          repo.icon = item.openGraphImageUrl;
      }
    }
    return projects.map(({ name, icon }) => {
      if (icon && URL.canParse(icon, "https://" + this.host)) {
        const url = new URL(icon, "https://" + this.host);
        if (url.protocol === "https:" && !url.username && !url.password)
          return { name, icon: url.href };
      }
      return name;
    });
  }
  path(repo: string) {
    project(repo, this.provider);
    return this.gh ? "repos/" + repo : "projects/" + encodeURIComponent(repo);
  }
  issue(repo: string, r: RemoteIssue) {
    check(!r.pull_request && r.title, "LINK");
    const number = r.iid || r.number;
    check(number, "LINK");
    const url =
      "https://" +
      this.host +
      "/" +
      repo +
      (this.gh ? "/" : "/-/") +
      "issues/" +
      number;
    const original = this.gh ? r.html_url : r.web_url;
    check(
      url === original ||
        (!this.gh &&
          original ===
            "https://" + this.host + "/" + repo + "/-/work_items/" + number),
      "LINK",
    );
    return {
      repo,
      number,
      url,
      title: r.title,
      body: r.body || r.description || "",
      closed: r.state === "closed",
      users: (r.assignees || []).map((a) => a.login || a.username),
    };
  }
  async one(repo: string, n: number) {
    check(Number.isSafeInteger(n) && n > 0);
    const result = this.issue(
      repo,
      await this.api(this.path(repo) + "/issues/" + n),
    );
    check(result.number === n, "LINK");
    return result;
  }
  async list(repo: string, page: number, mine?: string) {
    const filter = mine
      ? this.gh
        ? "&assignee=" + encodeURIComponent(mine)
        : "&assignee_username=" + encodeURIComponent(mine)
      : "";
    const rows: RemoteIssue[] = await this.api(
      this.path(repo) +
        "/issues?state=all&per_page=30&page=" +
        page +
        filter +
        (this.gh ? "&sort=updated" : "&order_by=updated_at"),
    );
    return {
      issues: rows
        .filter((i) => !i.pull_request)
        .map((i) => this.issue(repo, i)),
      more: rows.length === 30,
    };
  }
}
