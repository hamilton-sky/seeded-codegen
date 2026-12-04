// The UI's router, browser part: the current location from history (pushState + popstate) and a Link that
// navigates without reloading. Copied as is into every --ui app (src/web/runtime/navigation.tsx).
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

const snapshot = (): string => `${window.location.pathname}${window.location.search}`;

/**
 * Opens `url` (a path under the UI) without reloading the page. `replace` swaps the current history entry instead of
 * adding one, and keeps the scroll position: for a change inside the page (a tab), not a new page.
 */
export function navigate(url: string, { replace = false }: { replace?: boolean } = {}): void {
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  for (const listener of listeners) listener();
  if (!replace) window.scrollTo(0, 0);
}

/** The current pathname and query string; components using it re-render on every navigation. */
export function useLocation(): { pathname: string; search: string } {
  const url = useSyncExternalStore(subscribe, snapshot);
  const q = url.indexOf("?");
  return q === -1 ? { pathname: url, search: "" } : { pathname: url.slice(0, q), search: url.slice(q) };
}

/** An anchor to `to` that navigates in place on a plain click and behaves as a link otherwise. */
export function Link({ to, onClick, ...props }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { to: string }) {
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  };
  return <a href={to} onClick={click} {...props} />;
}
