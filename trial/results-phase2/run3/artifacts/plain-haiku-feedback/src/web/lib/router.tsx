import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";

/** The app is served under /ui; the routes below are written without that base. */
const BASE = "/ui";
const NAVIGATE_EVENT = "pf-navigate";

function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(NAVIGATE_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(NAVIGATE_EVENT, onChange);
  };
}

function currentUrl(): string {
  return window.location.pathname + window.location.search;
}

export interface Route {
  /** The path without the /ui base, e.g. `/feedback/3f2a`. */
  path: string;
  search: URLSearchParams;
}

export function useRoute(): Route {
  const raw = useSyncExternalStore(subscribe, currentUrl, currentUrl);
  const url = new URL(raw, "http://localhost");
  let path = url.pathname.replace(/^\/ui(?=\/|$)/, "");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return { path: path || "/", search: url.searchParams };
}

/** Moves within the app without a full page load. `to` is a full URL path such as `/ui/feedback`. */
export function navigate(to: string): void {
  if (to !== currentUrl()) window.history.pushState(null, "", to);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

export function uiPath(path: string): string {
  return `${BASE}${path}`;
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  /** A full URL path such as `/ui/feedback`. */
  to: string;
}

export function Link({ to, onClick, ...rest }: LinkProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>): void {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    navigate(to);
  }
  return <a href={to} onClick={handleClick} {...rest} />;
}
