import { exec } from "../remote/exec.ts";
import { glabEnv } from "../gitlab/gitlab.ts";
export async function loadProjectIcons(
  host: string,
  rows: { node_id?: string }[],
  projects: { name: string; icon?: string }[],
) {
  // GitHub exposes custom repository previews only through GraphQL.
  if (
    rows.length &&
    rows.every((r) => /^[a-zA-Z0-9_=-]+$/.test(r.node_id ?? ""))
  ) {
    const query = `query { nodes(ids: ${JSON.stringify(rows.map((r) => r.node_id))}) { ... on Repository { nameWithOwner usesCustomOpenGraphImage openGraphImageUrl } } }`;
    const result = await exec(
      "gh",
      ["api", "--hostname", host, "graphql", "-f", "query=" + query],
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
}
