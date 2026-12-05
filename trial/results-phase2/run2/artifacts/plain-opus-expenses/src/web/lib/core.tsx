import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/* ---------- labels ---------- */

export function labelOf(field: string): string {
  const spaced = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return "";
  return String(n);
}

/* ---------- session (who the UI acts as) ---------- */

const USER_KEY = "codegen-user-id";
const ROLE_KEY = "codegen-user-role";
const sessionListeners = new Set<() => void>();

export interface Session {
  userId: string | null;
  role: string | null;
}

let cachedSession: Session | null = null;
function readSession(): Session {
  const userId = localStorage.getItem(USER_KEY) || null;
  const role = localStorage.getItem(ROLE_KEY) || null;
  if (!cachedSession || cachedSession.userId !== userId || cachedSession.role !== role) {
    cachedSession = { userId, role };
  }
  return cachedSession;
}

export function setSession(userId: string, role: string) {
  if (userId.trim()) localStorage.setItem(USER_KEY, userId.trim());
  else localStorage.removeItem(USER_KEY);
  if (role && userId.trim()) localStorage.setItem(ROLE_KEY, role);
  else localStorage.removeItem(ROLE_KEY);
  sessionListeners.forEach((l) => l());
}

export function useSession(): Session {
  return useSyncExternalStore(
    (l) => {
      sessionListeners.add(l);
      window.addEventListener("storage", l);
      return () => {
        sessionListeners.delete(l);
        window.removeEventListener("storage", l);
      };
    },
    readSession,
  );
}

/* ---------- API ---------- */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function authHeaders(): Record<string, string> {
  const { userId, role } = readSession();
  const h: Record<string, string> = {};
  if (userId) {
    h["x-user-id"] = userId;
    if (role) h["x-user-role"] = role;
  }
  return h;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers = authHeaders();
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload });
  } catch {
    throw new ApiError(0, "Could not reach the server");
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

export async function downloadFile(path: string, filename: string) {
  const res = await fetch(path, { headers: authHeaders() });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/* ---------- router ---------- */

const BASE = "/ui";
const routeListeners = new Set<() => void>();
const getHref = () => window.location.pathname + window.location.search;

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const url = to.startsWith(BASE) ? to : BASE + to;
  if (opts.replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  routeListeners.forEach((l) => l());
  if (!opts.replace) window.scrollTo({ top: 0 });
}

export function useLocation() {
  const href = useSyncExternalStore((l) => {
    routeListeners.add(l);
    window.addEventListener("popstate", l);
    return () => {
      routeListeners.delete(l);
      window.removeEventListener("popstate", l);
    };
  }, getHref);
  const url = new URL(href, window.location.origin);
  let path = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname;
  if (!path.startsWith("/")) path = "/" + path;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return { path, search: url.searchParams };
}

export function Link({
  to,
  children,
  className,
  ...rest
}: { to: string; children: ReactNode; className?: string } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <a
      {...rest}
      href={BASE + to}
      className={className}
      onClick={(e) => {
        rest.onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

/* ---------- theme ---------- */

const THEME_KEY = "panel-frame-theme";
type Theme = "light" | "dark";
const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({ theme: "light", toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY && (e.newValue === "light" || e.newValue === "dark")) setTheme(e.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      localStorage.setItem(THEME_KEY, next);
      return next;
    });
  }, []);
  return <ThemeContext.Provider value={{ theme, toggle }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
