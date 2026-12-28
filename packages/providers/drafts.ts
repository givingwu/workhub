import { check } from "@workhub/contracts/errors.ts";

type Fields = Record<string, string | boolean>;
export interface DraftSource {
  branch: string;
  publication: { title: string; branch: string };
}
interface Permissions {
  push?: boolean;
  project_access?: { access_level: number };
  group_access?: { access_level: number };
}
export interface RemoteDraft {
  title?: string;
  number?: number;
  iid?: number;
  html_url?: string;
  web_url?: string;
  state?: string;
  draft?: boolean;
  head?: { ref?: string; sha?: string; repo?: { full_name?: string } };
  base?: { ref?: string };
  user?: { login?: string };
  body?: string;
  source_branch?: string;
  target_branch?: string;
  sha?: string;
  source_project_id?: number;
  target_project_id?: number;
  author?: { username?: string };
  description?: string;
}
export interface DraftAdapter {
  collection: string;
  webPath: string;
  filter(repo: string, branch: string): string;
  writable(project: { permissions?: Permissions }): boolean;
  create(run: DraftSource, description: string): Fields;
  update(fields: Fields): { method: string; fields: Fields };
  read(
    item: RemoteDraft,
    repo: string,
  ): {
    number?: number;
    url?: string;
    title?: string;
    open: boolean;
    draft: boolean;
    source?: string;
    target?: string;
    head?: string;
    repo?: string | null;
    author?: string;
    description?: string;
  };
}

const github: DraftAdapter = {
  collection: "/pulls",
  webPath: "/pull/",
  filter: (repo, branch) =>
    "?state=open&head=" + encodeURIComponent(repo.split("/")[0] + ":" + branch),
  writable: (p) => p.permissions?.push === true,
  create: (r, description) => ({
    title: r.publication.title,
    head: r.publication.branch,
    base: r.branch,
    body: description,
    draft: true,
  }),
  update: (fields) => ({
    method: "PATCH",
    fields: { title: fields.title, body: fields.body },
  }),
  read: (item) => ({
    title: item.title,
    number: item.number,
    url: item.html_url,
    open: item.state === "open",
    draft: item.draft === true,
    source: item.head?.ref,
    target: item.base?.ref,
    head: item.head?.sha,
    repo: item.head?.repo?.full_name,
    author: item.user?.login,
    description: item.body,
  }),
};
const gitlab: DraftAdapter = {
  collection: "/merge_requests",
  webPath: "/-/merge_requests/",
  filter: (_, branch) =>
    "?state=opened&source_branch=" + encodeURIComponent(branch),
  writable: (p) =>
    Math.max(
      p.permissions?.project_access?.access_level ?? 0,
      p.permissions?.group_access?.access_level ?? 0,
    ) >= 30,
  create: (r, description) => ({
    title: "Draft: " + r.publication.title,
    source_branch: r.publication.branch,
    target_branch: r.branch,
    description,
  }),
  update: (fields) => ({
    method: "PUT",
    fields: { title: fields.title, description: fields.description },
  }),
  read: (item, repo) => ({
    title: item.title,
    number: item.iid,
    url: item.web_url,
    open: item.state === "opened",
    draft: item.draft === true,
    source: item.source_branch,
    target: item.target_branch,
    head: item.sha,
    repo:
      item.source_project_id &&
      item.source_project_id === item.target_project_id
        ? repo
        : null,
    author: item.author?.username,
    description: item.description,
  }),
};
const adapters = new Map([
  ["GitHub", github],
  ["GitLab", gitlab],
]);
export function draftAdapter(provider: string) {
  const adapter = adapters.get(provider);
  check(adapter, "INVALID");
  return adapter;
}
