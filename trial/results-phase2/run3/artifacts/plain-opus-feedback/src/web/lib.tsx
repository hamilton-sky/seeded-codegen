import * as React from "react";
import { QueryClient } from "@tanstack/react-query";

export const AREAS = ["billing", "delivery", "product", "support", "website"] as const;
export const CHANNELS = ["email", "app", "phone", "store"] as const;

export interface Topic {
  id: string;
  name: string;
  feedbackCount: number;
  averageScore: number | null;
}

export interface Feedback {
  id: string;
  score: number;
  comment: string;
  channel: string;
  areas: string[];
  topicIds: string[];
  customerEmail: string | null;
  receivedAt: string;
  sentiment: "detractor" | "passive" | "promoter";
  status: "new" | "triaged" | "closed";
}

export interface Page<T> {
  items: T[];
  total: number;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) },
    });
  } catch {
    throw new ApiError(0, "Could not reach the server.");
  }
  if (res.status === 204) return undefined as T;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const msg = body && typeof body === "object" && "error" in body ? String((body as { error: unknown }).error) : res.statusText;
    throw new ApiError(res.status, msg || `Request failed (${res.status})`);
  }
  return body as T;
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      refetchOnWindowFocus: false,
      staleTime: 5_000,
    },
  },
});

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/* ---------- router ---------- */

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
if (typeof window !== "undefined") window.addEventListener("popstate", notify);

export function navigate(to: string, replace = false) {
  if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  window.scrollTo({ top: 0 });
  notify();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useLocation(): { path: string; search: URLSearchParams; href: string } {
  const href = React.useSyncExternalStore(subscribe, () => location.pathname + location.search);
  return React.useMemo(() => {
    const url = new URL(href, location.origin);
    let path = url.pathname.replace(/^\/ui/, "");
    if (path.length > 1) path = path.replace(/\/$/, "");
    return { path: path || "/", search: url.searchParams, href };
  }, [href]);
}

export function Link({ to, onClick, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  return (
    <a
      href={to}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
      {...props}
    />
  );
}

/* ---------- theme ---------- */

export type Theme = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = React.useState<Theme>(() => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"));
  React.useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);
  return [
    theme,
    (t) => {
      try {
        localStorage.setItem(THEME_KEY, t);
      } catch {
        /* ignore */
      }
      setTheme(t);
    },
  ];
}

/* ---------- labels and values ---------- */

export function show(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

export function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
