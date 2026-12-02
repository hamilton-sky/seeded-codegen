import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

const BASE = "/ui";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener("app:navigate", onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener("app:navigate", onChange);
  };
}

function snapshot(): string {
  return window.location.pathname + window.location.search;
}

/** The current location, relative to /ui (for example "/projects/abc"). */
export function useLocation(): { path: string; search: URLSearchParams } {
  const full = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(full, window.location.origin);
  let path = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname;
  path = "/" + path.split("/").filter(Boolean).join("/");
  return { path, search: url.searchParams };
}

export function href(to: string): string {
  return BASE + to;
}

/** Moves to another page without a full page load. */
export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (options.replace) window.history.replaceState(null, "", href(to));
  else window.history.pushState(null, "", href(to));
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event("app:navigate"));
}

export function Link({ to, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  function handle(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigate(to);
  }
  return <a href={href(to)} onClick={handle} {...props} />;
}
