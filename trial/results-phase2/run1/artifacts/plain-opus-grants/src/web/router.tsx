import { useSyncExternalStore } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Link } from "@mui/material";
import type { SxProps, Theme } from "@mui/material";

const BASE = "/ui";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

function snapshot() {
  return window.location.pathname + window.location.search;
}

export function href(to: string): string {
  return BASE + (to.startsWith("/") ? to : `/${to}`);
}

/** Moves inside the app without a page load. `to` is relative to /ui. */
export function navigate(to: string, options: { replace?: boolean } = {}) {
  const url = href(to);
  if (options.replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  listeners.forEach((l) => l());
  if (!options.replace) window.scrollTo({ top: 0 });
}

export function useLocation() {
  const current = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(current, window.location.origin);
  let path = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname;
  if (!path.startsWith("/")) path = `/${path}`;
  return { path, search: url.searchParams, searchString: url.search };
}

export function AppLink(props: {
  to: string;
  children: ReactNode;
  sx?: SxProps<Theme>;
  testId?: string;
  onNavigate?: () => void;
}) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(props.to);
    props.onNavigate?.();
  };
  return (
    <Link href={href(props.to)} onClick={onClick} underline="hover" sx={props.sx} data-testid={props.testId}>
      {props.children}
    </Link>
  );
}
