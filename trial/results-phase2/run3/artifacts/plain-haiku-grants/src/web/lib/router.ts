import { useSyncExternalStore, type MouseEvent } from "react";

// A small client router: the app's own paths are relative to /ui (so "/proposals/x" is /ui/proposals/x).
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

window.addEventListener("popstate", emit);

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): string {
  return window.location.pathname + window.location.search;
}

export function uiPath(to: string): string {
  return `/ui${to}`;
}

export function navigate(to: string): void {
  window.history.pushState({}, "", uiPath(to));
  window.scrollTo(0, 0);
  emit();
}

// Props for a link that stays inside the page (no full page load).
export function linkProps(to: string) {
  return {
    href: uiPath(to),
    onClick: (event: MouseEvent<Element>) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate(to);
    },
  };
}

export interface Route {
  pathname: string;
  params: URLSearchParams;
}

export function useRoute(): Route {
  const raw = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(raw, window.location.origin);
  const pathname = url.pathname.replace(/^\/ui(?=\/|$)/, "") || "/";
  return { pathname, params: url.searchParams };
}
