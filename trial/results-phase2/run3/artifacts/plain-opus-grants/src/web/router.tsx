import type { MouseEvent, ReactNode } from "react";
import { create } from "zustand";
import MuiLink from "@mui/material/Link";

const BASE = "/ui";

function current() {
  let path = window.location.pathname;
  if (path.startsWith(BASE)) path = path.slice(BASE.length);
  path = "/" + path.replace(/^\/+|\/+$/g, "");
  return { path, search: window.location.search };
}

interface RouteState {
  path: string;
  search: string;
  sync: () => void;
}

export const useRoute = create<RouteState>((set) => ({
  ...current(),
  sync: () => set(current()),
}));

window.addEventListener("popstate", () => useRoute.getState().sync());

/** `to` is relative to /ui, e.g. "/proposals/1". */
export function navigate(to: string, replace = false) {
  const url = BASE + (to.startsWith("/") ? to : "/" + to);
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  useRoute.getState().sync();
  window.scrollTo({ top: 0 });
}

export function useSearchParams(): URLSearchParams {
  const search = useRoute((s) => s.search);
  return new URLSearchParams(search);
}

export function href(to: string) {
  return BASE + to;
}

export function Link({ to, children, ...rest }: { to: string; children: ReactNode; [k: string]: unknown }) {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <MuiLink href={href(to)} onClick={onClick} underline="hover" {...rest}>
      {children}
    </MuiLink>
  );
}

/** Props that make an MUI Button act as an in-app link. */
export function linkProps(to: string) {
  return {
    href: href(to),
    onClick: (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      navigate(to);
    },
  };
}
