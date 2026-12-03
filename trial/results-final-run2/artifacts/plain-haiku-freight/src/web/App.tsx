import { Layout } from "./components/Layout";
import { Alert } from "./components/ui";
import { useLocation } from "./lib/router";
import { DetailPage } from "./pages/DetailPage";
import { FormPage } from "./pages/FormPage";
import { ListPage } from "./pages/ListPage";
import { findResource, resources, type Resource } from "./resources";

type Route =
  | { kind: "list"; resource: Resource }
  | { kind: "new"; resource: Resource }
  | { kind: "detail"; resource: Resource; id: string }
  | { kind: "edit"; resource: Resource; id: string }
  | { kind: "missing" };

/** /ui/<path>, /ui/<path>/new, /ui/<path>/<id>, /ui/<path>/<id>/edit; /ui/ shows the first resource's list. */
export function matchRoute(pathname: string): Route {
  const relative = pathname.replace(/^\/ui(?=\/|$)/, "");
  const segments = relative
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => decodeURIComponent(segment));
  if (segments.length === 0) return { kind: "list", resource: resources[0] };
  const resource = findResource(segments[0]);
  if (!resource) return { kind: "missing" };
  if (segments.length === 1) return { kind: "list", resource };
  if (segments.length === 2 && segments[1] === "new") return { kind: "new", resource };
  if (segments.length === 2) return { kind: "detail", resource, id: segments[1] };
  if (segments.length === 3 && segments[2] === "edit") return { kind: "edit", resource, id: segments[1] };
  return { kind: "missing" };
}

export function App() {
  const location = useLocation();
  const route = matchRoute(location.pathname);
  return (
    <Layout>
      {route.kind === "list" && <ListPage key={`list-${route.resource.path}`} resource={route.resource} />}
      {route.kind === "new" && <FormPage key={`new-${route.resource.path}`} resource={route.resource} id={null} />}
      {route.kind === "edit" && (
        <FormPage key={`edit-${route.resource.path}-${route.id}`} resource={route.resource} id={route.id} />
      )}
      {route.kind === "detail" && (
        <DetailPage key={`detail-${route.resource.path}-${route.id}`} resource={route.resource} id={route.id} />
      )}
      {route.kind === "missing" && <Alert testId="not-found">Page not found.</Alert>}
    </Layout>
  );
}
