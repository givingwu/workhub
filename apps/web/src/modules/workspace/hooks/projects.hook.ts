import { short } from "@/models/Workspace.model";
import type { workspaceApi } from "@/services/Workspace.service";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import type { Project } from "../models/Project.model";

export function useProjects(
  api: ReturnType<typeof workspaceApi>,
  owner: string | undefined,
  local: boolean,
) {
  const projectQuery = useInfiniteQuery({
    queryKey: ["projects", owner],
    initialPageParam: 1,
    enabled: !!owner,
    queryFn: ({ pageParam, signal }) =>
      api.projects({ page: pageParam }, signal),
    getNextPageParam: (page, _pages, pageNumber) =>
      !local && page.length === 20 ? pageNumber + 1 : undefined,
  });
  const projectMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const item of projectQuery.data?.pages.flat() ?? []) {
      const project = typeof item === "string" ? { name: item } : item;
      map.set(project.name, project);
    }
    return map;
  }, [projectQuery.data]);
  const projects = useMemo(() => Array.from(projectMap.keys()), [projectMap]);
  const duplicateNames = useMemo(() => {
    const seen = new Set<string>(),
      duplicates = new Set<string>();
    for (const path of projects) {
      const name = short(path) ?? path;
      if (seen.has(name)) duplicates.add(name);
      seen.add(name);
    }
    return duplicates;
  }, [projects]);
  function projectLabel(path: string) {
    const name = short(path) ?? path;
    if (!duplicateNames.has(name)) return name;
    if (!local) return path;
    const parent = path.split("/").slice(1, -1).join("/");
    return parent ? name + " · " + parent : name;
  }
  const loading = projectQuery.isFetching;
  const more = projectQuery.hasNextPage;
  const projectError = projectQuery.error?.message;
  const { fetchNextPage } = projectQuery;
  const moreProjects = useCallback(() => {
    if (!loading && more) void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage, loading, more]);
  const observeProjectEnd = useCallback(
    (end: HTMLDivElement | null) => {
      if (!end) return;
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) moreProjects();
        },
        { root: end.parentElement, rootMargin: "0px 0px 96px" },
      );
      observer.observe(end);
      return () => observer.disconnect();
    },
    [moreProjects],
  );
  return {
    projectQuery,
    projectMap,
    projects,
    projectLabel,
    loading,
    more,
    projectError,
    moreProjects,
    observeProjectEnd,
  };
}
