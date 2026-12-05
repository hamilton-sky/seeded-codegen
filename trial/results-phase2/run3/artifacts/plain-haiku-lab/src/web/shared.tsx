import type { ReactNode } from "react";
import { navigate } from "./router";

const LABELS: Record<string, string> = { sampleId: "Sample" };

/** A field's label: its name split into words, capitalised (sampleId -> Sample). */
export function labelOf(field: string): string {
  if (field in LABELS) return LABELS[field];
  const words = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

export function AlertBox({ testId, error }: { testId: string; error: unknown }) {
  return (
    <div role="alert" data-testid={testId}>
      {errorMessage(error)}
    </div>
  );
}

export function Busy() {
  return <div aria-busy="true" className="busy">Loading…</div>;
}

export function FieldShell({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <div id={`${id}-error`} className="field-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}

export function Pagination({
  testId,
  page,
  total,
  pageSize,
  pageHref,
}: {
  testId: string;
  page: number;
  total: number;
  pageSize: number;
  pageHref: (page: number) => string;
}) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  return (
    <PaginationControls testId={testId} page={page} last={last} pageHref={pageHref} />
  );
}

function PaginationControls({
  testId,
  page,
  last,
  pageHref,
}: {
  testId: string;
  page: number;
  last: number;
  pageHref: (page: number) => string;
}) {
  return (
    <nav data-testid={testId} className="pagination" aria-label="Pagination">
      <PageButton label="Previous" disabled={page <= 1} to={pageHref(page - 1)} />
      <span className="pf-pagination-status">Page {page}</span>
      <PageButton label="Next" disabled={page >= last} to={pageHref(page + 1)} />
    </nav>
  );
}

function PageButton({ label, disabled, to }: { label: string; disabled: boolean; to: string }) {
  return (
    <button type="button" disabled={disabled} onClick={() => navigate(to)}>
      {label}
    </button>
  );
}

/** Display of a value in a cell or on a detail page. */
export function display(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}
