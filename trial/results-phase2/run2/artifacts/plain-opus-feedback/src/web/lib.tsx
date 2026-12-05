import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from "react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { create } from "zustand";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/* ---------- API ---------- */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { accept: "application/json" } };
  if (body !== undefined) {
    init.headers = { accept: "application/json", "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const AREAS = ["billing", "delivery", "product", "support", "website"] as const;
export const CHANNELS = ["email", "app", "phone", "store"] as const;
export const STATUSES = ["new", "triaged", "closed"] as const;
export const SENTIMENTS = ["detractor", "passive", "promoter"] as const;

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
  sentiment: string;
  status: string;
}

export interface Page<T> {
  items: T[];
  total: number;
}

/* ---------- Router ---------- */

const listeners = new Set<() => void>();
function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  window.addEventListener("popstate", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("popstate", cb);
  };
}
const snapshot = (): string => window.location.pathname + window.location.search;

export function navigate(to: string, replace = false): void {
  if (replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  window.scrollTo({ top: 0 });
  listeners.forEach((l) => l());
}

export function useLocation(): { path: string; search: URLSearchParams } {
  const href = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(href, window.location.origin);
  let path = url.pathname.replace(/^\/ui/, "");
  if (path.length > 1) path = path.replace(/\/$/, "");
  return { path: path || "/", search: url.searchParams };
}

export function Link({
  href,
  onClick,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  };
  return <a href={href} onClick={handle} {...rest} />;
}

/* ---------- Theme ---------- */

type Theme = "light" | "dark";
const THEME_KEY = "panel-frame-theme";

function initialTheme(): Theme {
  const t = document.documentElement.dataset.theme;
  return t === "dark" ? "dark" : "light";
}

export const useTheme = create<{ theme: Theme; toggle: () => void }>((set, get) => ({
  theme: initialTheme(),
  toggle: () => {
    const next: Theme = get().theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore */
    }
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    set({ theme: next });
  },
}));

/* ---------- Labels and formatting ---------- */

export function label(field: string): string {
  const spaced = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function withQuery(base: string, params: Record<string, string | string[] | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, x));
    else if (v !== "") sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `${base}?${s}` : base;
}
