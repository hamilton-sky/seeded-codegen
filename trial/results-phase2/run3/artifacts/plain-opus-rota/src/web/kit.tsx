import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Badge, Button, ConfirmDialog, DescriptionList, EmptyState, Skeleton, Table, TextField, type TableColumn } from "panel-frame-ui";
import type { z } from "zod";

/** `fullName` → `Full name`. */
export function label(field: string): string {
  const words = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading" className="app-loading">
      <Skeleton className="app-skeleton" />
      <Skeleton className="app-skeleton" />
      <Skeleton className="app-skeleton" />
    </div>
  );
}

export function PageAlert({ path, message }: { path: string; message?: string | null }) {
  if (!message) return null;
  return (
    <Alert tone="error" data-testid={`${path}-alert`}>
      {message}
    </Alert>
  );
}

export type Column<Row> = { key: string; header?: string; cell?: (row: Row) => ReactNode; align?: "start" | "end" };

/** panel-frame-ui's Table, with a data-testid on the table and on every row. */
export function DataTable<Row extends { id: string }>({
  path,
  rows,
  columns,
  caption,
}: {
  path: string;
  rows: Row[];
  columns: Column<Row>[];
  caption: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trs = ref.current?.querySelectorAll("tbody > tr");
    trs?.forEach((tr, i) => {
      const row = rows[i];
      if (row) tr.setAttribute("data-testid", `${path}-row-${row.id}`);
    });
  });
  const cols: TableColumn<Row>[] = columns.map((c) => ({
    key: c.key,
    header: c.header ?? label(c.key),
    cell: c.cell,
    align: c.align,
  }));
  return (
    <div ref={ref} data-testid={`${path}-table`} className="app-table">
      <Table caption={caption} hideCaption columns={cols} rows={rows} rowKey={(r) => r.id} />
    </div>
  );
}

export function Empty({ path, title, description, action }: { path: string; title: string; description?: string; action?: ReactNode }) {
  return (
    <div data-testid={`${path}-empty`}>
      <EmptyState title={title} description={description} action={action} />
    </div>
  );
}

export function Detail({ path, items }: { path: string; items: [string, ReactNode][] }) {
  return (
    <DescriptionList data-testid={`${path}-detail`} items={items.map(([l, value]) => ({ label: l, value: value ?? "" }))} />
  );
}

export function Chips({ items }: { items: string[] }) {
  return (
    <span className="app-chips">
      {items.map((t, i) => (
        <Badge key={i} tone="accent">
          {t}
        </Badge>
      ))}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const tone = status === "open" || status === "confirmed" ? "success" : status === "cancelled" ? "danger" : "neutral";
  return <Badge tone={tone}>{status}</Badge>;
}

export type FieldErrors = Record<string, string>;

export function issuesToErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    if (!out[key]) out[key] = issue.message.startsWith("Invalid") ? `${label(key)}: ${issue.message}` : issue.message;
  }
  return out;
}

/** A text-like control with the contract's id, data-testid and label. */
export function Input({
  path,
  field,
  value,
  onChange,
  error,
  type = "text",
  hint,
}: {
  path: string;
  field: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  hint?: string;
}) {
  return (
    <TextField
      id={`${path}-field-${field}`}
      data-testid={`${path}-field-${field}`}
      name={field}
      label={label(field)}
      type={type}
      value={value}
      hint={hint}
      error={error}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** Text typed into a number field: kept as typed, checked by the schema. */
export function toNumber(text: string): number | undefined {
  const t = text.trim();
  if (t === "") return undefined;
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}

export function DeleteControl({ path, onConfirm, busy, what }: { path: string; onConfirm: () => void; busy: boolean; what: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="danger" data-testid={`${path}-delete`} onClick={() => setOpen(true)}>
        Delete
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`Delete ${what}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        confirmVariant="danger"
        confirmDisabled={busy}
        onConfirm={() => {
          setOpen(false);
          onConfirm();
        }}
        confirmButtonProps={{ "data-testid": `${path}-confirm-delete` }}
      />
    </>
  );
}
