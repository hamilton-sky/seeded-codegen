import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from "react";

const listeners = new Set<() => void>();

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  window.addEventListener("popstate", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("popstate", cb);
  };
}

function snapshot(): string {
  return window.location.pathname + window.location.search;
}

/** Moves within the app without a page load. */
export function navigate(to: string): void {
  window.history.pushState(null, "", to);
  listeners.forEach((cb) => cb());
  window.scrollTo(0, 0);
}

export function useLocationString(): string {
  return useSyncExternalStore(subscribe, snapshot);
}

export function Link(props: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; children?: ReactNode }) {
  const { to, children, onClick, ...rest } = props;
  return (
    <a
      {...rest}
      href={to}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

export type Route =
  | { kind: "list"; path: string; params: URLSearchParams }
  | { kind: "new"; path: string }
  | { kind: "detail"; path: string; id: string }
  | { kind: "edit"; path: string; id: string };

export function parseRoute(location: string): Route {
  const url = new URL(location, "http://ui.local");
  const segs = url.pathname
    .replace(/^\/ui\/?/, "")
    .split("/")
    .filter((s) => s.length > 0);
  const path = segs[0] ?? "people";
  if (segs.length <= 1) return { kind: "list", path, params: url.searchParams };
  if (segs[1] === "new") return { kind: "new", path };
  if (segs.length === 2) return { kind: "detail", path, id: decodeURIComponent(segs[1]) };
  return { kind: "edit", path, id: decodeURIComponent(segs[1]) };
}
