import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

const BASE = "/ui";

function subscribe(cb: () => void) {
  window.addEventListener("popstate", cb);
  window.addEventListener("app:navigate", cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener("app:navigate", cb);
  };
}

const snapshot = () => window.location.pathname + window.location.search;

/** The app path under /ui (always starting with "/") and its query. */
export function useLocation(): { path: string; search: URLSearchParams; key: string } {
  const loc = useSyncExternalStore(subscribe, snapshot);
  const [pathname, query = ""] = loc.split("?");
  let path = pathname!.startsWith(BASE) ? pathname!.slice(BASE.length) : pathname!;
  if (!path.startsWith("/")) path = "/" + path;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return { path, search: new URLSearchParams(query), key: loc };
}

/** Moves within the page (no full load). `to` is an app path such as /shifts/new. */
export function navigate(to: string, replace = false) {
  const url = BASE + (to.startsWith("/") ? to : "/" + to);
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  window.dispatchEvent(new Event("app:navigate"));
  if (!replace) window.scrollTo({ top: 0 });
}

export function href(to: string) {
  return BASE + (to.startsWith("/") ? to : "/" + to);
}

export function Link({ to, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return (
    <a
      {...props}
      href={href(to)}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}
