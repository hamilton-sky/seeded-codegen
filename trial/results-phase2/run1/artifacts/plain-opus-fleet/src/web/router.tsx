import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import MuiLink from "@mui/material/Link";

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

export function navigate(to: string, replace = false): void {
  if (replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  listeners.forEach((l) => l());
  window.scrollTo({ top: 0 });
}

export function useLocationKey(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.pathname + window.location.search,
  );
}

export function useRoute(): { segments: string[]; query: URLSearchParams } {
  const key = useLocationKey();
  const [pathname, search = ""] = key.split("?");
  const rest = pathname.replace(/^\/ui\/?/, "");
  const segments = rest.split("/").filter(Boolean).map(decodeURIComponent);
  return { segments, query: new URLSearchParams(search) };
}

export function onLinkClick(to: string) {
  return (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  };
}

export function Link({ to, children, testId }: { to: string; children: ReactNode; testId?: string }) {
  return (
    <MuiLink href={to} onClick={onLinkClick(to)} data-testid={testId} underline="hover">
      {children}
    </MuiLink>
  );
}
