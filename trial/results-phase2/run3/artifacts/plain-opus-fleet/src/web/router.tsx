import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { Link as MuiLink } from "@mui/material";

const listeners = new Set<() => void>();

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  window.addEventListener("popstate", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("popstate", cb);
  };
}

export function navigate(to: string, replace = false): void {
  if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  listeners.forEach((l) => l());
  window.scrollTo(0, 0);
}

function snapshot(): string {
  return location.pathname + location.search;
}

/** The current route, relative to /ui (e.g. "/vans/123"), and its query. */
export function useRoute(): { path: string; query: URLSearchParams } {
  const full = useSyncExternalStore(subscribe, snapshot);
  const [pathname, search = ""] = full.split("?");
  let path = pathname.replace(/^\/ui/, "");
  path = path.replace(/\/+$/, "") || "/";
  return { path, query: new URLSearchParams(search) };
}

export function clickHandler(to: string) {
  return (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    e.preventDefault();
    navigate(to);
  };
}

export function Link({ to, children, testId }: { to: string; children: ReactNode; testId?: string }) {
  return (
    <MuiLink href={to} onClick={clickHandler(to)} data-testid={testId} underline="hover">
      {children}
    </MuiLink>
  );
}
