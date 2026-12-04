// The UI's router, pure part: the four URL shapes of a resource under /ui, and the list page in ?page=<n>.
// No DOM here, so node --test can run it; navigation.tsx wires it to the browser.
// Copied as is into every --ui app (src/web/runtime/router.ts).

/** Where the UI lives on the app's port (vite's base, without the trailing slash). */
export const BASE = "/ui";

export type Route =
  | { page: "home" }
  | { page: "list"; path: string }
  | { page: "new"; path: string }
  | { page: "detail"; path: string; id: string }
  | { page: "edit"; path: string; id: string };

/** The id in a URL segment, or null when the segment is not valid percent-encoding. */
function decode(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch (e) {
    if (e instanceof URIError) return null;
    throw e;
  }
}

/** The route a pathname names, or null when it names none of `paths` in one of the four shapes. */
export function matchRoute(pathname: string, paths: readonly string[]): Route | null {
  if (pathname === BASE || pathname === `${BASE}/`) return { page: "home" };
  if (!pathname.startsWith(`${BASE}/`)) return null;
  const parts = pathname.slice(BASE.length + 1).replace(/\/$/, "").split("/");
  const [path, second, third] = parts;
  if (path === undefined || !paths.includes(path) || parts.length > 3) return null;
  if (second === undefined) return { page: "list", path };
  if (second === "new" && third === undefined) return { page: "new", path };
  const id = second === "" ? null : decode(second);
  if (id === null) return null;
  if (third === undefined) return { page: "detail", path, id };
  if (third === "edit") return { page: "edit", path, id };
  return null;
}

/** The URL of a route; a list page other than 1 goes in ?page=<n>. */
export function routeUrl(route: Route, listPage = 1): string {
  switch (route.page) {
    case "home":
      return `${BASE}/`;
    case "list":
      return `${BASE}/${route.path}${listPage > 1 ? `?page=${listPage}` : ""}`;
    case "new":
      return `${BASE}/${route.path}/new`;
    case "detail":
      return `${BASE}/${route.path}/${encodeURIComponent(route.id)}`;
    case "edit":
      return `${BASE}/${route.path}/${encodeURIComponent(route.id)}/edit`;
  }
}

/** The list page from a query string (`?page=2`): a whole number from 1, anything else is page 1. */
export function pageParam(search: string): number {
  const raw = new URLSearchParams(search).get("page");
  if (raw === null || !/^[1-9]\d{0,8}$/.test(raw)) return 1;
  return Number(raw);
}

// ── Query parameters of the layout views ─────────────────────────────────────

/** The row a sheet shows over the list: `?open=<id>`, else null. */
export function openParam(search: string): string | null {
  const id = new URLSearchParams(search).get("open");
  return id === null || id === "" ? null : id;
}

/** What the sheet shows: `?mode=edit` is the edit form, anything else the row. */
export function modeParam(search: string): "view" | "edit" {
  return new URLSearchParams(search).get("mode") === "edit" ? "edit" : "view";
}

/** The tab a detail page shows: `?tab=<id>` (a nested list's path, or `details`), else null. */
export function tabParam(search: string): string | null {
  const id = new URLSearchParams(search).get("tab");
  return id === null || id === "" ? null : id;
}

/** `?view=board` or `?view=table`: how a resource with a state machine shows its list, else null (its default). */
export function viewParam(search: string): "table" | "board" | null {
  const view = new URLSearchParams(search).get("view");
  return view === "board" || view === "table" ? view : null;
}

/**
 * `pathname` with `search` changed: each key of `changes` is set, or removed when its value is null. The other
 * parameters (the list's page, its view) stay. The URL of "the same page, with the sheet open".
 */
export function withParams(pathname: string, search: string, changes: Record<string, string | null>): string {
  const params = new URLSearchParams(search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) params.delete(key);
    else params.set(key, value);
  }
  const text = params.toString();
  return text === "" ? pathname : `${pathname}?${text}`;
}
