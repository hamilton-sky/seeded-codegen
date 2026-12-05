import type { MouseEvent } from "react";
import { useSyncExternalStore } from "react";

const EVENT = "ui-navigate";

function subscribe(callback: () => void): () => void {
  window.addEventListener("popstate", callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener(EVENT, callback);
  };
}

function snapshot(): string {
  return window.location.pathname + window.location.search;
}

// The current path and query, re-rendering when the app navigates.
export function usePathname(): string {
  return useSyncExternalStore(subscribe, snapshot, () => "/ui/");
}

// In-app navigation: no full page load, so the polling page objects keep their page.
export function navigate(to: string): void {
  window.history.pushState({}, "", to);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(EVENT));
}

export function linkClick(e: MouseEvent<HTMLAnchorElement>, to: string): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(to);
}
