import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

const BASE = "/ui";
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

window.addEventListener("popstate", notify);

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const snapshot = () => window.location.pathname + window.location.search;

/** The app's own location: the path under /ui (always starting with /) and the query. */
export function useLocation(): { path: string; search: URLSearchParams; key: string } {
  const key = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(key, window.location.origin);
  let path = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname;
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return { path, search: url.searchParams, key };
}

/** Moves to an app path (such as "/laptops?page=2") without a page load. */
export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const href = BASE + (to.startsWith("/") ? to : `/${to}`);
  if (opts.replace) window.history.replaceState(null, "", href);
  else window.history.pushState(null, "", href);
  window.scrollTo(0, 0);
  notify();
}

export function href(to: string): string {
  return BASE + (to.startsWith("/") ? to : `/${to}`);
}

export function Link({ to, onClick, ...props }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: string }) {
  function handle(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  }
  return <a href={href(to)} onClick={handle} {...props} />;
}
