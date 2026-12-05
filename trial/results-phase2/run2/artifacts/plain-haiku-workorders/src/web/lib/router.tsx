import { useSyncExternalStore } from "react";
import type { AnchorHTMLAttributes, MouseEvent } from "react";

// A small client router: the URL is the state, and navigation stays in the page.
const listeners = new Set<() => void>();

function currentHref(): string {
  return window.location.pathname + window.location.search;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

export function useHref(): string {
  return useSyncExternalStore(subscribe, currentHref);
}

export function navigate(to: string): void {
  if (to !== currentHref()) {
    window.history.pushState(null, "", to);
    window.scrollTo(0, 0);
  }
  listeners.forEach((listener) => listener());
}

// The path inside the app, with the /ui base and any trailing slash removed.
export function stripBase(href: string): string {
  const pathname = href.split("?")[0];
  const rest = pathname.replace(/^\/ui(?=\/|$)/, "");
  return rest || "/";
}

export function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const wanted = pattern.split("/").filter(Boolean);
  const actual = path.split("/").filter(Boolean);
  if (wanted.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < wanted.length; i++) {
    const part = wanted[i];
    if (part.startsWith(":")) params[part.slice(1)] = decodeURIComponent(actual[i]);
    else if (part !== actual[i]) return null;
  }
  return params;
}

export function Link({
  to,
  onClick,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  }
  return <a href={to} onClick={handleClick} {...rest} />;
}
