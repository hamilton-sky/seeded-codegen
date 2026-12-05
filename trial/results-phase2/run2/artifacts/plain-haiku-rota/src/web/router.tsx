import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";

// A small router: the app lives under /ui, and moves stay in the page (no full reloads).
export const BASE = "/ui";
const NAVIGATED = "rota-navigated";

function subscribe(callback: () => void): () => void {
  window.addEventListener("popstate", callback);
  window.addEventListener(NAVIGATED, callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener(NAVIGATED, callback);
  };
}

function snapshot(): string {
  return window.location.pathname + window.location.search;
}

// The current path and query string, e.g. ["/shifts", "?status=open"].
export function splitLocation(loc: string): [string, string] {
  const at = loc.indexOf("?");
  return at < 0 ? [loc, ""] : [loc.slice(0, at), loc.slice(at)];
}

export function useLocationString(): string {
  return useSyncExternalStore(subscribe, snapshot);
}

// `to` is a path under /ui, such as "/shifts?status=open".
export function navigate(to: string): void {
  window.history.pushState({}, "", BASE + to);
  window.dispatchEvent(new Event(NAVIGATED));
}

export function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const want = pattern.split("/").filter(Boolean);
  const got = path.split("/").filter(Boolean);
  if (want.length !== got.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    const w = want[i];
    if (w.startsWith(":")) params[w.slice(1)] = decodeURIComponent(got[i]);
    else if (w !== got[i]) return null;
  }
  return params;
}

export function Link(props: { to: string; className?: string; testId?: string; children: ReactNode }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(props.to);
  };
  return (
    <a href={BASE + props.to} className={props.className} data-testid={props.testId} onClick={onClick}>
      {props.children}
    </a>
  );
}
