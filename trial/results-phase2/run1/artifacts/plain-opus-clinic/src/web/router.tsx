import { useSyncExternalStore } from "react";
import type { MouseEvent, ReactNode } from "react";
import Link from "@mui/material/Link";

const EVENT = "app:navigate";

function subscribe(cb: () => void) {
  window.addEventListener("popstate", cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener(EVENT, cb);
  };
}

function snapshot() {
  return window.location.pathname + window.location.search;
}

export function useUrl(): { path: string; query: string } {
  const s = useSyncExternalStore(subscribe, snapshot);
  const i = s.indexOf("?");
  return i < 0 ? { path: s, query: "" } : { path: s.slice(0, i), query: s.slice(i + 1) };
}

/** Moves within the page: never a full page load. */
export function navigate(to: string, replace = false) {
  if (replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  window.dispatchEvent(new Event(EVENT));
  window.scrollTo({ top: 0 });
}

export function AppLink({ to, children }: { to: string; children: ReactNode }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
  return (
    <Link href={to} onClick={onClick} underline="hover" sx={{ fontWeight: 600 }}>
      {children}
    </Link>
  );
}
