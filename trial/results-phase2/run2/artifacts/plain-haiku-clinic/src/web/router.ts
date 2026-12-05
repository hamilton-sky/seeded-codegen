import { useSyncExternalStore } from "react";

// A small router: pushState for moves inside the app, popstate for back and forward.
function subscribe(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

function snapshot(): string {
  return window.location.pathname + window.location.search;
}

export function useLocation(): { pathname: string; search: string } {
  const full = useSyncExternalStore(subscribe, snapshot);
  const at = full.indexOf("?");
  return at < 0 ? { pathname: full, search: "" } : { pathname: full.slice(0, at), search: full.slice(at) };
}

export function navigate(to: string): void {
  if (snapshot() === to) return;
  window.history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
