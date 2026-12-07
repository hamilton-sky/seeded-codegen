// Which page the current URL shows: the router's match, limited to the pages the resource's operations allow.
// `/ui/` shows the dashboard (the spec's `ui.home`) or the first resource's list. A list is a table or, for a resource
// with a state machine, a board (`?view=`); a resource whose detail is a sheet shows its row over the list when the URL
// holds `?open=<id>` (and `&mode=edit` for its edit form).
// Copied as is into every --ui app (src/web/runtime/pages.tsx).
import { EmptyState } from "../ui/index.tsx";
import { BoardPage } from "./board-page.tsx";
import { boardable, type ResourceConfig } from "./config.ts";
import { DashboardPage } from "./dashboard-page.tsx";
import { DetailPage } from "./detail-page.tsx";
import { FormPage } from "./form-page.tsx";
import { ListPage } from "./list-page.tsx";
import { useLocation } from "./navigation.tsx";
import { matchRoute, modeParam, openParam, viewParam } from "./router.ts";

/** What `/ui/` shows. */
export type Home = "list" | "dashboard";

/** The path `useCurrentPath` answers on the dashboard: no resource's, so no resource's link is the current one. */
export const HOME_PATH = "/";

/** A resource's list: its board when it is one (the spec's `view`, or `?view=board`), else its table; with the sheet over it when the URL opens a row. */
function Listing({ resource, resources }: { resource: ResourceConfig; resources: ResourceConfig[] }) {
  const { search } = useLocation();
  const view = viewParam(search) ?? resource.view;
  const open = resource.detail === "sheet" && resource.get ? openParam(search) : null;
  const list =
    view === "board" && boardable(resource) ? (
      <BoardPage key={`${resource.path}-board`} resource={resource} resources={resources} />
    ) : (
      <ListPage key={`${resource.path}-list`} resource={resource} resources={resources} />
    );
  if (open === null) return list;
  return (
    <>
      {list}
      {modeParam(search) === "edit" && resource.edit ? (
        <FormPage id={open} key={`${resource.path}-${open}-sheet-edit`} resource={resource} resources={resources} sheet />
      ) : (
        <DetailPage id={open} key={`${resource.path}-${open}-sheet`} resource={resource} resources={resources} sheet />
      )}
    </>
  );
}

export function Pages({ resources, home = "list" }: { resources: ResourceConfig[]; home?: Home }) {
  const { pathname } = useLocation();
  const route = matchRoute(
    pathname,
    resources.map((r) => r.path),
  );
  const notFound = <EmptyState description="Choose a page from the navigation." icon="compass" title="Page not found" />;
  if (route === null) return notFound;
  if (route.page === "home" && home === "dashboard") return <DashboardPage resources={resources} />;
  const resource = route.page === "home" ? resources[0] : resources.find((r) => r.path === route.path);
  if (resource === undefined) return notFound;
  switch (route.page) {
    case "home":
    case "list":
      if (resource.list) return <Listing resource={resource} resources={resources} />;
      return route.page === "home" ? <FormPage key={`${resource.path}-new`} resource={resource} resources={resources} /> : notFound;
    case "new":
      return <FormPage key={`${resource.path}-new`} resource={resource} resources={resources} />;
    case "detail":
      return resource.get ? <DetailPage id={route.id} key={`${resource.path}-${route.id}`} resource={resource} resources={resources} /> : notFound;
    case "edit":
      return resource.get && resource.edit ? <FormPage id={route.id} key={`${resource.path}-${route.id}-edit`} resource={resource} resources={resources} /> : notFound;
  }
}

/** The path of the resource the current page belongs to (`/ui/` belongs to the first, or to no resource on the dashboard), for the navigation. */
export function useCurrentPath(resources: ResourceConfig[], home: Home = "list"): string | undefined {
  const { pathname } = useLocation();
  const route = matchRoute(
    pathname,
    resources.map((r) => r.path),
  );
  if (route === null) return undefined;
  if (route.page === "home") return home === "dashboard" ? HOME_PATH : resources[0]?.path;
  return route.path;
}
