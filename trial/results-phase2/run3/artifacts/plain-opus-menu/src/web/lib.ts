import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { useSyncExternalStore } from "react";
import { QueryClient } from "@tanstack/react-query";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/* ---------- router ---------- */

const listeners = new Set<() => void>();
window.addEventListener("popstate", () => listeners.forEach((l) => l()));

export function navigate(to: string, replace = false): void {
  if (replace) history.replaceState(null, "", to);
  else history.pushState(null, "", to);
  listeners.forEach((l) => l());
  window.scrollTo({ top: 0 });
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useLocation(): { pathname: string; search: string } {
  const href = useSyncExternalStore(subscribe, () => location.pathname + location.search);
  const i = href.indexOf("?");
  return i < 0
    ? { pathname: href, search: "" }
    : { pathname: href.slice(0, i), search: href.slice(i) };
}

/* ---------- API ---------- */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "The server could not be reached.");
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

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5_000, refetchOnWindowFocus: false, retry: false },
  },
});

export type Row = { id: string } & Record<string, unknown>;

/* ---------- resources ---------- */

export type FieldKind = "text" | "number" | "enum" | "ref" | "bool";

export interface Field {
  name: string;
  kind: FieldKind;
  options?: readonly string[];
  ref?: string;
  /** false for values the server sets */
  input?: boolean;
  max?: number;
  decimals?: number;
}

export interface FilterDef {
  field: string;
  kind: "text" | "bool" | "range";
  param?: string;
  minParam?: string;
  maxParam?: string;
}

export interface Resource {
  path: string;
  title: string;
  singular: string;
  blurb: string;
  fields: Field[];
  filters: FilterDef[];
  search: boolean;
  actions: string[];
  child?: { path: string; via: string; title: string };
}

export const resources: Resource[] = [
  {
    path: "ingredients",
    title: "Ingredients",
    singular: "ingredient",
    blurb: "What we buy, the unit we buy it in and what one unit costs us.",
    fields: [
      { name: "name", kind: "text" },
      { name: "unit", kind: "enum", options: ["kg", "l", "each"] },
      { name: "costPerUnit", kind: "number", max: 1000, decimals: 2 },
    ],
    filters: [{ field: "unit", kind: "text" }],
    search: true,
    actions: [],
  },
  {
    path: "dishes",
    title: "Dishes",
    singular: "dish",
    blurb: "What each dish costs us and what we keep. Our floor is a 65% margin.",
    fields: [
      { name: "name", kind: "text" },
      { name: "section", kind: "enum", options: ["starter", "main", "dessert", "drink"] },
      { name: "price", kind: "number", max: 500, decimals: 2 },
      { name: "cost", kind: "number", input: false },
      { name: "margin", kind: "number", input: false },
      { name: "lowMargin", kind: "bool", input: false },
      { name: "lineCount", kind: "number", input: false },
      { name: "status", kind: "enum", options: ["draft", "on-menu", "retired"], input: false },
    ],
    filters: [
      { field: "section", kind: "text" },
      { field: "status", kind: "text" },
      { field: "lowMargin", kind: "bool" },
      { field: "price", kind: "range", minParam: "price.gte", maxParam: "price.lte" },
      { field: "margin", kind: "range", minParam: "margin.gte", maxParam: "margin.lt" },
    ],
    search: true,
    actions: ["publish", "retire", "rework"],
    child: { path: "dish-lines", via: "dishId", title: "Recipe" },
  },
  {
    path: "dish-lines",
    title: "Recipe lines",
    singular: "dish line",
    blurb: "Every line of every recipe: an ingredient, how much goes in and what it costs.",
    fields: [
      { name: "dishId", kind: "ref", ref: "dishes" },
      { name: "ingredientId", kind: "ref", ref: "ingredients" },
      { name: "quantity", kind: "number", max: 100, decimals: 3 },
      { name: "lineCost", kind: "number", input: false },
    ],
    filters: [{ field: "ingredientId", kind: "text" }],
    search: false,
    actions: [],
  },
];

export function resourceOf(path: string): Resource | undefined {
  return resources.find((r) => r.path === path);
}

export function label(name: string): string {
  const s = name
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fieldLabel(f: Field): string {
  if (f.kind === "ref" && f.ref) return label(resourceOf(f.ref)?.singular ?? f.name);
  return label(f.name);
}

export function displayField(res: Resource): string | undefined {
  return res.fields.find((f) => f.kind === "text" && f.input !== false)?.name;
}

export function displayValue(res: Resource, row: Row): string {
  const f = displayField(res);
  const v = f ? row[f] : undefined;
  return typeof v === "string" ? v : row.id;
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

/** Checks a typed number against a field's rules; returns an error message or null. */
export function checkNumber(raw: string, f: Field): string | null {
  const t = raw.trim();
  if (t === "") return `${fieldLabel(f)} is required.`;
  if (!/^\d+(\.\d+)?$/.test(t)) return `${fieldLabel(f)} must be a number, like 12.5.`;
  const decimals = t.includes(".") ? t.split(".")[1].replace(/0+$/, "").length : 0;
  if (f.decimals !== undefined && decimals > f.decimals)
    return `${fieldLabel(f)} takes at most ${f.decimals} decimals.`;
  const n = Number(t);
  if (n <= 0) return `${fieldLabel(f)} must be more than 0.`;
  if (f.max !== undefined && n > f.max) return `${fieldLabel(f)} must be at most ${f.max}.`;
  return null;
}
