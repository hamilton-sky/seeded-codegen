import type { MouseEvent, ReactNode } from "react";
import { create } from "zustand";
import { Link as MuiLink } from "@mui/material";

const BASE = "/ui";

type Loc = { path: string; search: string };

function readLocation(): Loc {
  let path = window.location.pathname;
  if (path.startsWith(BASE)) path = path.slice(BASE.length);
  path = path.replace(/\/+$/, "") || "/";
  return { path, search: window.location.search };
}

export const useLocation = create<Loc>(() => readLocation());

window.addEventListener("popstate", () => useLocation.setState(readLocation()));

export function href(to: string): string {
  return BASE + (to.startsWith("/") ? to : `/${to}`);
}

/** Moves inside the app without a page load. `to` is relative to /ui. */
export function navigate(to: string, opts: { replace?: boolean } = {}): void {
  const url = href(to);
  if (opts.replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  useLocation.setState(readLocation());
  window.scrollTo({ top: 0 });
}

export function useSearchParam(name: string): string | null {
  const search = useLocation((s) => s.search);
  return new URLSearchParams(search).get(name);
}

export function Link(props: { to: string; children: ReactNode; testId?: string }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(props.to);
  };
  return (
    <MuiLink href={href(props.to)} onClick={onClick} data-testid={props.testId} underline="hover">
      {props.children}
    </MuiLink>
  );
}
