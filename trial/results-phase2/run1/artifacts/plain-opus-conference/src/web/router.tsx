import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { Link as MuiLink, type LinkProps } from "@mui/material";

export const BASE = "/ui";

function subscribe(cb: () => void) {
  window.addEventListener("popstate", cb);
  window.addEventListener("app:navigate", cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener("app:navigate", cb);
  };
}

const snapshot = () => window.location.pathname + window.location.search;

/** The current app path (without /ui) and its query. */
export function useLocation() {
  const full = useSyncExternalStore(subscribe, snapshot);
  const [rawPath, search = ""] = full.split("?");
  let path = rawPath!.startsWith(BASE) ? rawPath!.slice(BASE.length) : rawPath!;
  path = "/" + path.split("/").filter(Boolean).join("/");
  return { path, query: new URLSearchParams(search) };
}

export function href(to: string) {
  return BASE + to;
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const url = href(to);
  if (opts.replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  window.dispatchEvent(new Event("app:navigate"));
  window.scrollTo({ top: 0 });
}

function onLinkClick(e: MouseEvent<HTMLAnchorElement>, to: string) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  navigate(to);
}

/** An anchor handed to the router, so moving between pages never reloads. */
export function Link({ to, children, ...rest }: { to: string; children: ReactNode } & Omit<LinkProps, "href">) {
  return (
    <MuiLink href={href(to)} onClick={(e) => onLinkClick(e, to)} {...rest}>
      {children}
    </MuiLink>
  );
}

export function linkProps(to: string) {
  return { href: href(to), onClick: (e: MouseEvent<HTMLAnchorElement>) => onLinkClick(e, to) };
}
