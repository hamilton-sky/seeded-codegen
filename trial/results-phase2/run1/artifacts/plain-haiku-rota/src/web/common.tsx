import { useLayoutEffect, useRef, type ReactNode } from "react";
import { create } from "zustand";
import { Alert, EmptyState, Skeleton, Table, type TableColumn } from "panel-frame-ui";

/** The error line of a page: `<path>-alert`, shown only when there is a message. */
export function ErrorAlert({ testid, message }: { testid: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <Alert tone="error" role="alert" data-testid={testid}>
      {message}
    </Alert>
  );
}

/** What a page shows while a request runs. Removed once the data is there. */
export function Loading() {
  return (
    <div aria-busy="true" className="loading">
      <Skeleton />
      <Skeleton />
      <Skeleton />
    </div>
  );
}

export function Empty({ testid, title, children }: { testid: string; title: string; children?: ReactNode }) {
  return (
    <div data-testid={testid}>
      <EmptyState title={title} description={children} />
    </div>
  );
}

/**
 * A list's table, with `<path>-table` around it and `<path>-row-<id>` on each row.
 * The panel-frame-ui Table does not take per-row attributes, so the rows are tagged after render.
 */
export function RowTable<Row extends { id: string }>({
  path,
  caption,
  rows,
  columns,
}: {
  path: string;
  caption: string;
  rows: Row[];
  columns: TableColumn<Row>[];
}) {
  const wrap = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trs = wrap.current?.querySelectorAll("tbody > tr");
    trs?.forEach((tr, i) => {
      const row = rows[i];
      if (row) tr.setAttribute("data-testid", `${path}-row-${row.id}`);
    });
  });
  return (
    <div ref={wrap} data-testid={`${path}-table`} className="table-wrap">
      <Table caption={caption} hideCaption columns={columns} rows={rows} rowKey={(row) => row.id} />
    </div>
  );
}

/** A time as the API gives it (UTC), shown with its zone. */
export function fmtTime(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}

/** Zod issues keyed by their first path segment, for showing under each field. */
export function fieldErrorsOf(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "");
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

/** A small zustand store for a form's draft: what someone typed, before it is sent. */
export function makeDraft<T extends Record<string, string>>(initial: T) {
  return create<{
    values: T;
    set: (key: keyof T, value: string) => void;
    load: (values: T) => void;
  }>()((set) => ({
    values: initial,
    set: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } as T })),
    load: (values) => set({ values }),
  }));
}

/** Builds a query string from the set, non-empty values. */
export function queryOf(params: Record<string, string>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== "") search.set(key, value);
  const text = search.toString();
  return text ? `?${text}` : "";
}
