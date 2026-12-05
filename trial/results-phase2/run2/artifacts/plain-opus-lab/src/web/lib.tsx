import { Table, type TableColumn } from "panel-frame-ui";
import {
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type AnchorHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";

/* ---------- routing: history API, no full page loads ---------- */

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
window.addEventListener("popstate", notify);

export function navigate(to: string, replace = false): void {
  if (replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  notify();
  window.scrollTo(0, 0);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = () => window.location.pathname + window.location.search;

export function useLocation(): { path: string; search: URLSearchParams; href: string } {
  const href = useSyncExternalStore(subscribe, snapshot);
  const url = new URL(href, window.location.origin);
  return { path: url.pathname, search: url.searchParams, href };
}

export function Link({
  to,
  children,
  ...rest
}: { to: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  }
  return (
    <a href={to} onClick={onClick} {...rest}>
      {children}
    </a>
  );
}

/* ---------- API ---------- */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init?.method ?? "GET",
      headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "The server could not be reached");
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

/* ---------- types ---------- */

export type Page<T> = { items: T[]; total: number };

export type Sample = {
  id: string;
  number: string;
  kind: string;
  collectedAt: string;
  location: string;
  temperature: number;
  notes: string | null;
  status: string;
  archivedAt: string | null;
  handlingCount: number;
};

export type Handling = {
  id: string;
  sampleId: string;
  handledBy: string;
  handledAt: string;
  step: string;
  note: string | null;
};

export const KINDS = ["blood", "tissue", "water", "soil"];
export const STATUSES = ["received", "in-analysis", "reported", "disposed"];
export const STEPS = ["received", "moved", "aliquoted", "analysed", "disposed"];
export const PAGE_SIZE = 25;

/* ---------- labels and values ---------- */

export function label(field: string): string {
  const spaced = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function show(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

/* ---------- validation helpers ---------- */

const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/i;

export function checkTime(value: string): string | undefined {
  const text = value.trim();
  if (!text) return "Required";
  if (!ZONED.test(text) || Number.isNaN(Date.parse(text)))
    return "Use a date-time with a time zone, like 2026-11-30T14:05:00Z";
  if (Date.parse(text) > Date.now()) return "Must not be in the future";
  return undefined;
}

export function zonedOrEmpty(value: string): boolean {
  const text = value.trim();
  return !text || (ZONED.test(text) && !Number.isNaN(Date.parse(text)));
}

/* ---------- a panel-frame-ui Table whose rows carry data-testids ---------- */

export function DataTable<Row extends { id: string }>({
  testid,
  columns,
  rows,
  caption,
}: {
  testid: string;
  columns: TableColumn<Row>[];
  rows: Row[];
  caption: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trs = ref.current?.querySelectorAll("tbody > tr") ?? [];
    trs.forEach((tr, index) => {
      const row = rows[index];
      if (row) tr.setAttribute("data-testid", `${testid}-row-${row.id}`);
    });
  });
  return (
    <div ref={ref}>
      <Table
        data-testid={`${testid}-table`}
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        caption={caption}
        hideCaption
      />
    </div>
  );
}
