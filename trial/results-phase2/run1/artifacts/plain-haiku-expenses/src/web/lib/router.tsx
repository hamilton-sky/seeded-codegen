import { useSyncExternalStore } from "react";
import type { AnchorHTMLAttributes, MouseEvent } from "react";

// A small router: pages move with pushState, so a full page load never happens.
const NAVIGATE_EVENT = "app:navigate";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(NAVIGATE_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(NAVIGATE_EVENT, onChange);
  };
}

function snapshot(): string {
  return window.location.href;
}

export function useLocation(): URL {
  const href = useSyncExternalStore(subscribe, snapshot, snapshot);
  return new URL(href);
}

export function navigate(to: string): void {
  window.history.pushState(null, "", to);
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

export function Link({ to, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return (
    <a
      href={to}
      {...rest}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        event.preventDefault();
        navigate(to);
      }}
    />
  );
}

export interface Route {
  resource: "cost-centres" | "expenses" | null;
  view: "list" | "new" | "detail" | "edit";
  id: string;
}

export function matchRoute(pathname: string): Route {
  const parts = pathname.replace(/^\/ui/, "").split("/").filter(Boolean);
  const resource = parts[0] ?? "cost-centres";
  if (resource !== "cost-centres" && resource !== "expenses") {
    return { resource: null, view: "list", id: "" };
  }
  const second = parts[1];
  if (!second) return { resource, view: "list", id: "" };
  if (second === "new") return { resource, view: "new", id: "" };
  if (parts[2] === "edit") return { resource, view: "edit", id: second };
  return { resource, view: "detail", id: second };
}
