// Which page the current URL shows: the router's match, limited to the pages the resource's operations allow.
// `/ui/` shows the first resource's list. Copied as is into every --ui app (src/web/runtime/pages.tsx).
import { EmptyState } from "../ui/index.tsx";
import type { ResourceConfig } from "./config.ts";
import { DetailPage } from "./detail-page.tsx";
import { FormPage } from "./form-page.tsx";
import { ListPage } from "./list-page.tsx";
import { useLocation } from "./navigation.tsx";
import { matchRoute } from "./router.ts";

export function Pages({ resources }: { resources: ResourceConfig[] }) {
  const { pathname } = useLocation();
  const route = matchRoute(
    pathname,
    resources.map((r) => r.path),
  );
  const notFound = <EmptyState description="Choose a page from the navigation." title="Page not found" />;
  if (route === null) return notFound;
  const resource = route.page === "home" ? resources[0] : resources.find((r) => r.path === route.path);
  if (resource === undefined) return notFound;
  switch (route.page) {
    case "home":
    case "list":
      if (resource.list) return <ListPage key={`${resource.path}-list`} resource={resource} resources={resources} />;
      return route.page === "home" ? <FormPage key={`${resource.path}-new`} resource={resource} resources={resources} /> : notFound;
    case "new":
      return <FormPage key={`${resource.path}-new`} resource={resource} resources={resources} />;
    case "detail":
      return resource.get ? <DetailPage id={route.id} key={`${resource.path}-${route.id}`} resource={resource} resources={resources} /> : notFound;
    case "edit":
      return resource.get && resource.edit ? <FormPage id={route.id} key={`${resource.path}-${route.id}-edit`} resource={resource} resources={resources} /> : notFound;
  }
}

/** The path of the resource the current page belongs to (`/ui/` belongs to the first), for the navigation. */
export function useCurrentPath(resources: ResourceConfig[]): string | undefined {
  const { pathname } = useLocation();
  const route = matchRoute(
    pathname,
    resources.map((r) => r.path),
  );
  if (route === null) return undefined;
  return route.page === "home" ? resources[0]?.path : route.path;
}
