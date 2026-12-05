import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { fetchAll } from "./api.ts";
import type { Row } from "./api.ts";
import { lisbonTime, SPECS } from "./resources.ts";
import type { FieldSpec, ResPath, ResourceSpec } from "./resources.ts";

export function ErrorAlert({ res, message }: { res: string; message: string }) {
  return (
    <Alert severity="error" data-testid={`${res}-alert`} sx={{ my: 2 }}>
      {message}
    </Alert>
  );
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-label="Loading" sx={{ py: 1 }}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={36} sx={{ mb: 1 }} />
      ))}
    </Box>
  );
}

/** The lists of practitioners and patients, to name references. */
export function useRefs(spec: ResourceSpec) {
  const needs = new Set(spec.fields.filter((f) => f.kind === "ref").map((f) => f.ref));
  const pr = useQuery({
    queryKey: ["practitioners", "list", ""],
    queryFn: () => fetchAll("practitioners"),
    enabled: needs.has("practitioners"),
  });
  const pa = useQuery({
    queryKey: ["patients", "list", ""],
    queryFn: () => fetchAll("patients"),
    enabled: needs.has("patients"),
  });
  const pending = (needs.has("practitioners") && pr.isPending) || (needs.has("patients") && pa.isPending);
  const rows = (path: ResPath): Row[] =>
    (path === "practitioners" ? pr.data?.items : path === "patients" ? pa.data?.items : undefined) ?? [];
  const name = (path: ResPath, id: string): string => {
    const row = rows(path).find((r) => r.id === id);
    return row ? SPECS[path].display(row) : id;
  };
  return { pending, rows, name };
}

export type Refs = ReturnType<typeof useRefs>;

const STATUS_COLOR: Record<string, "default" | "primary" | "secondary" | "success" | "warning" | "error" | "info"> = {
  booked: "primary",
  arrived: "info",
  done: "success",
  cancelled: "default",
  "no-show": "warning",
};

export function StatusChip({ status }: { status: string }) {
  return <Chip size="small" label={status} color={STATUS_COLOR[status] ?? "default"} variant="outlined" />;
}

export function DateTime({ iso }: { iso: string }) {
  return (
    <span title={`${iso} (UTC)`}>
      {lisbonTime(iso)} <span className="muted">Lisbon · {iso}</span>
    </span>
  );
}

/** How a value is shown in a table cell or on the detail page. */
export function FieldValue({ field, row, refs }: { field: FieldSpec; row: Row; refs: Refs }): ReactNode {
  const v = row[field.name];
  if (v === null || v === undefined || v === "") return null;
  if (field.kind === "ref" && field.ref) return refs.name(field.ref, String(v));
  if (field.kind === "datetime") return <DateTime iso={String(v)} />;
  if (field.name === "status") return <StatusChip status={String(v)} />;
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

type ControlProps = {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
};

function Shell({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? (
        <span className="field-error" id={`${id}-error`}>
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function TextControl({ id, label, value, onChange, error, type = "text" }: ControlProps & { type?: string }) {
  return (
    <Shell id={id} label={label} error={error}>
      <input
        className="field-control"
        id={id}
        data-testid={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
    </Shell>
  );
}

export function TextAreaControl({ id, label, value, onChange, error }: ControlProps) {
  return (
    <Shell id={id} label={label} error={error}>
      <textarea
        className="field-control"
        id={id}
        data-testid={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
    </Shell>
  );
}

export function SelectControl({
  id,
  label,
  value,
  onChange,
  error,
  options,
}: ControlProps & { options: { value: string; text: string }[] }) {
  return (
    <Shell id={id} label={label} error={error}>
      <select
        className="field-control"
        id={id}
        data-testid={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <option value=""></option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.text}
          </option>
        ))}
      </select>
    </Shell>
  );
}

/** A native <dialog> that asks before deleting. */
export function ConfirmDelete({
  res,
  open,
  title,
  pending,
  onCancel,
  onConfirm,
}: {
  res: string;
  open: boolean;
  title: string;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="confirm-dialog" onClose={onCancel} aria-labelledby={`${res}-confirm-title`}>
      <Typography id={`${res}-confirm-title`} variant="h6" sx={{ mb: 1 }}>
        Delete {title}?
      </Typography>
      <Typography variant="body2" sx={{ mb: 3 }} className="muted">
        This cannot be undone.
      </Typography>
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          variant="contained"
          color="error"
          data-testid={`${res}-confirm-delete`}
          onClick={onConfirm}
          disabled={pending}
        >
          Delete
        </Button>
      </Stack>
    </dialog>
  );
}

export function Pagination({
  res,
  page,
  pages,
  onPage,
}: {
  res: string;
  page: number;
  pages: number;
  onPage: (p: number) => void;
}) {
  return (
    <Stack
      data-testid={`${res}-pagination`}
      direction="row"
      spacing={2}
      alignItems="center"
      justifyContent="flex-end"
      sx={{ mt: 2 }}
    >
      <Button variant="outlined" size="small" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status" aria-live="polite">
        Page {page} of {pages}
      </span>
      <Button variant="outlined" size="small" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </Stack>
  );
}
