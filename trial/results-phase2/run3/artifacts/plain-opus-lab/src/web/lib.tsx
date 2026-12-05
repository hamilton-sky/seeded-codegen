import { useSyncExternalStore, type MouseEvent, type ReactNode } from "react";

/* ---------- routing (history API, no full page loads) ---------- */

const NAV_EVENT = "app:navigate";

function subscribe(callback: () => void): () => void {
  window.addEventListener("popstate", callback);
  window.addEventListener(NAV_EVENT, callback);
  return () => {
    window.removeEventListener("popstate", callback);
    window.removeEventListener(NAV_EVENT, callback);
  };
}

export function useLocation(): { path: string; search: URLSearchParams } {
  const href = useSyncExternalStore(subscribe, () => window.location.pathname + window.location.search);
  const url = new URL(href, window.location.origin);
  return { path: url.pathname, search: url.searchParams };
}

export function navigate(to: string, replace = false): void {
  if (replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  window.dispatchEvent(new Event(NAV_EVENT));
  window.scrollTo(0, 0);
}

export function Link({
  to,
  children,
  className,
  ...rest
}: { to: string; children: ReactNode; className?: string } & Record<`data-${string}` | `aria-${string}`, string | undefined>) {
  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(to);
  }
  return (
    <a href={to} onClick={onClick} className={className} {...rest}>
      {children}
    </a>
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

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { Accept: "application/json" } };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { ...init.headers, "Content-Type": "application/json" };
  }
  let res: Response;
  try {
    res = await fetch(path, init);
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
      data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

/* ---------- labels and shown values ---------- */

export function label(field: string): string {
  const words = field
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function show(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export const ZONED_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

/* ---------- a table with the testids the contract asks for ---------- */

export type Column<Row> = { key: string; header: string; cell?: (row: Row) => ReactNode };

export function DataTable<Row extends { id: string }>({
  path,
  caption,
  columns,
  rows,
}: {
  path: string;
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
}) {
  return (
    <div className="pf-table-wrap">
      <table className="pf-table" data-testid={`${path}-table`}>
        <caption className="pf-visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" data-align="start">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-testid={`${path}-row-${row.id}`}>
              {columns.map((c) => (
                <td key={c.key} data-align="start">
                  {c.cell ? c.cell(row) : show((row as Record<string, unknown>)[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
