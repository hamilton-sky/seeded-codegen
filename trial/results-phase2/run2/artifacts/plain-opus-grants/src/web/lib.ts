import { useSyncExternalStore } from "react";
import { useQueries } from "@tanstack/react-query";
import { create } from "zustand";

/* ---------- API ---------- */

export type Row = { id: string } & Record<string, unknown>;
export type Page = { items: Row[]; total: number };

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { accept: "application/json" };
  const user = localStorage.getItem("codegen-user-id");
  const role = localStorage.getItem("codegen-user-role");
  if (user) {
    headers["x-user-id"] = user;
    if (role) headers["x-user-role"] = role;
  }
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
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

export async function fetchAll(path: string): Promise<Row[]> {
  if (path === "proposals") return (await api<Page>("GET", "/proposals?limit=1000")).items;
  return api<Row[]>("GET", `/${path}`);
}

/* ---------- Router ---------- */

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("popstate", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("popstate", cb);
  };
}

export function navigate(to: string, replace = false) {
  if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  window.scrollTo({ top: 0 });
  listeners.forEach((l) => l());
}

export function useLocation() {
  const href = useSyncExternalStore(subscribe, () => location.pathname + location.search);
  const i = href.indexOf("?");
  return { pathname: i < 0 ? href : href.slice(0, i), search: i < 0 ? "" : href.slice(i) };
}

/* ---------- Display helpers ---------- */

export type Lookup = (path: string, id: unknown) => string;

export function displayOf(path: string, row: Row): string {
  const key = path === "organisations" ? "name" : path === "reviewers" ? "userName" : path === "proposals" ? "title" : "id";
  const v = row[key];
  return typeof v === "string" && v ? v : row.id;
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

export function useLookups(paths: string[]) {
  const results = useQueries({
    queries: paths.map((p) => ({ queryKey: ["all", p], queryFn: () => fetchAll(p) })),
  });
  const pending = results.some((r) => r.isPending);
  const byPath = new Map<string, Row[]>();
  paths.forEach((p, i) => byPath.set(p, results[i]?.data ?? []));
  const lookup: Lookup = (path, id) => {
    if (id === null || id === undefined || id === "") return "";
    const found = (byPath.get(path) ?? []).find((r) => r.id === id);
    return found ? displayOf(path, found) : String(id);
  };
  const rowsOf = (path: string): Row[] => byPath.get(path) ?? [];
  return { pending, lookup, rowsOf };
}

/* ---------- Stores (UI state only) ---------- */

type Session = { userId: string; role: string; signIn: (userId: string, role: string) => void };

export const useSession = create<Session>()((set) => ({
  userId: localStorage.getItem("codegen-user-id") ?? "",
  role: localStorage.getItem("codegen-user-role") ?? "",
  signIn: (userId, role) => {
    if (userId) localStorage.setItem("codegen-user-id", userId);
    else localStorage.removeItem("codegen-user-id");
    if (userId && role) localStorage.setItem("codegen-user-role", role);
    else localStorage.removeItem("codegen-user-role");
    set({ userId, role: userId ? role : "" });
  },
}));

export type Mode = "light" | "dark";

function initialMode(): Mode {
  const d = document.documentElement.dataset.theme;
  return d === "dark" ? "dark" : "light";
}

export const useThemeMode = create<{ mode: Mode; toggle: () => void }>()((set) => ({
  mode: initialMode(),
  toggle: () => set((s) => ({ mode: s.mode === "light" ? "dark" : "light" })),
}));

/** Half-finished "new" forms, one draft per resource. */
export const useFormDrafts = create<{
  drafts: Record<string, Record<string, string>>;
  setField: (path: string, field: string, value: string) => void;
  clear: (path: string) => void;
}>()((set) => ({
  drafts: {},
  setField: (path, field, value) =>
    set((s) => ({ drafts: { ...s.drafts, [path]: { ...(s.drafts[path] ?? {}), [field]: value } } })),
  clear: (path) =>
    set((s) => {
      const next = { ...s.drafts };
      delete next[path];
      return { drafts: next };
    }),
}));

export type ProposalFilters = {
  q: string;
  status: string;
  organisationId: string;
  amountMin: string;
  amountMax: string;
  scoreMin: string;
};

export const emptyFilters: ProposalFilters = {
  q: "",
  status: "",
  organisationId: "",
  amountMin: "",
  amountMax: "",
  scoreMin: "",
};

/** The filter form of the applications list, before Apply. */
export const useProposalFilters = create<{
  draft: ProposalFilters;
  setField: (k: keyof ProposalFilters, v: string) => void;
  load: (f: ProposalFilters) => void;
}>()((set) => ({
  draft: { ...emptyFilters },
  setField: (k, v) => set((s) => ({ draft: { ...s.draft, [k]: v } })),
  load: (f) => set({ draft: f }),
}));
