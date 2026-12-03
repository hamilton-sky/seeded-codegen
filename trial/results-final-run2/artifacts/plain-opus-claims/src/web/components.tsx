import { useEffect, useRef } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import {
  Box,
  Button,
  Chip,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
  useTheme,
} from "@mui/material";
import { alpha, styled } from "@mui/material/styles";
import type { Theme } from "@mui/material/styles";
import { Link } from "./router.tsx";
import { RESOURCES, displayOf, fetchAll, fieldLabel, formatValue } from "./resources.ts";
import type { FieldDef, Lookups, ResourceDef, ResourceKey, Row } from "./resources.ts";

/* ---------- loading ---------- */

export function Busy({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-live="polite" sx={{ py: 1 }}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={34} sx={{ mb: 1, opacity: 1 - i * 0.15 }} />
      ))}
    </Box>
  );
}

/* ---------- reference lookups ---------- */

export function lookupQuery(key: ResourceKey) {
  return { queryKey: [key, "lookup"], queryFn: () => fetchAll(RESOURCES[key]) };
}

export function useLookups(keys: ResourceKey[]): { lookups: Lookups; rows: Partial<Record<ResourceKey, Row[]>>; pending: boolean } {
  const results = useQueries({ queries: keys.map(lookupQuery) });
  const lookups: Lookups = {};
  const rows: Partial<Record<ResourceKey, Row[]>> = {};
  keys.forEach((key, i) => {
    const data = results[i]?.data;
    if (data) {
      rows[key] = data;
      lookups[key] = new Map(data.map((r) => [r.id, displayOf(RESOURCES[key], r)]));
    }
  });
  return { lookups, rows, pending: results.some((r) => r.isPending) };
}

/* ---------- status chip ---------- */

const STATUS_COLORS: Record<string, "default" | "primary" | "success" | "error" | "warning" | "info"> = {
  draft: "default",
  submitted: "info",
  "in-review": "warning",
  approved: "success",
  denied: "error",
  paid: "primary",
  withdrawn: "default",
  lapsed: "default",
};

export function ValueView({ field, value, lookups }: { field: FieldDef; value: unknown; lookups: Lookups }) {
  const text = formatValue(field, value, lookups);
  if (field.name === "status" && text) {
    return <Chip size="small" label={text} color={STATUS_COLORS[text] ?? "default"} variant="outlined" />;
  }
  if (field.kind === "ref" && field.ref && text) {
    return <Link to={`/${RESOURCES[field.ref].path}/${String(value)}`}>{text}</Link>;
  }
  return <>{text}</>;
}

/* ---------- table ---------- */

export function DataTable({
  def,
  rows,
  lookups,
  omit,
}: {
  def: ResourceDef;
  rows: Row[];
  lookups: Lookups;
  omit?: string;
}) {
  const cols = def.fields.filter((f) => f.name !== omit);
  const numeric = (f: FieldDef) => f.kind === "int" || f.kind === "number" || /Count$|Total$|^amount$/.test(f.name);
  return (
    <TableContainer
      data-testid={`${def.path}-table`}
      sx={{ border: 1, borderColor: "divider", borderRadius: 2, bgcolor: "background.paper", boxShadow: "var(--pf-shadow)" }}
    >
      <Table size="small">
        <TableHead>
          <TableRow>
            {cols.map((f) => (
              <TableCell key={f.name} align={numeric(f) ? "right" : "left"}>
                {fieldLabel(f)}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} data-testid={`${def.path}-row-${row.id}`} hover>
              {cols.map((f, i) => {
                const text = formatValue(f, row[f.name], lookups);
                return (
                  <TableCell
                    key={f.name}
                    align={numeric(f) ? "right" : "left"}
                    sx={
                      f.kind === "longtext"
                        ? { maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }
                        : undefined
                    }
                  >
                    {i === 0 ? (
                      <Link to={`/${def.path}/${row.id}`}>{text || row.id}</Link>
                    ) : f.name === "status" ? (
                      <ValueView field={f} value={row[f.name]} lookups={lookups} />
                    ) : (
                      text
                    )}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/* ---------- pagination ---------- */

export function Pagination({
  path,
  page,
  pages,
  total,
  onPage,
}: {
  path: string;
  page: number;
  pages: number;
  total: number;
  onPage: (page: number) => void;
}) {
  return (
    <Box
      data-testid={`${path}-pagination`}
      sx={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 2, mt: 2 }}
    >
      <Typography variant="body2" color="text.secondary">
        {total} in all
      </Typography>
      <Button variant="outlined" size="small" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <Typography className="pf-pagination-status" sx={{ fontWeight: 600, minWidth: 64, textAlign: "center" }}>
        {`Page ${page}`}
      </Typography>
      <Button variant="outlined" size="small" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </Box>
  );
}

/* ---------- native dialog ---------- */

export function NativeDialog({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const theme = useTheme();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      style={{
        background: theme.palette.background.paper,
        color: theme.palette.text.primary,
        border: `1px solid ${theme.palette.divider}`,
        borderRadius: 14,
        padding: 24,
        width: "min(440px, calc(100vw - 32px))",
        boxShadow: "var(--pf-shadow)",
      }}
    >
      {children}
    </dialog>
  );
}

/* ---------- form controls ---------- */

const controlCss = (theme: Theme) => ({
  width: "100%",
  font: "inherit",
  fontSize: "0.95rem",
  padding: "9px 12px",
  borderRadius: 8,
  border: `1px solid ${theme.palette.divider}`,
  background: theme.palette.background.paper,
  color: theme.palette.text.primary,
  transition: "border-color 150ms ease, box-shadow 150ms ease",
  "&:focus": {
    outline: "none",
    borderColor: theme.palette.primary.main,
    boxShadow: `0 0 0 3px ${alpha(theme.palette.primary.main, 0.18)}`,
  },
  "&[aria-invalid='true']": { borderColor: theme.palette.error.main },
});

export const NativeInput = styled("input")(({ theme }) => controlCss(theme));
export const NativeTextArea = styled("textarea")(({ theme }) => ({ ...controlCss(theme), resize: "vertical" as const }));
export const NativeSelect = styled("select")(({ theme }) => controlCss(theme));
export const Label = styled("label")(({ theme }) => ({
  fontSize: "0.85rem",
  fontWeight: 600,
  color: theme.palette.text.secondary,
}));

export type Option = { value: string; label: string };

export function FieldControl({
  def,
  field,
  value,
  onChange,
  error,
  options,
}: {
  def: ResourceDef;
  field: FieldDef;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  options?: Option[];
}) {
  const id = `${def.path}-field-${field.name}`;
  const errorId = `${id}-error`;
  const common = {
    id,
    name: field.name,
    "data-testid": id,
    "aria-invalid": error ? ("true" as const) : undefined,
    "aria-describedby": error ? errorId : undefined,
    value,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onChange(e.target.value),
  };
  let control: ReactNode;
  if (field.kind === "longtext") {
    control = <NativeTextArea {...common} rows={3} />;
  } else if (field.kind === "enum" || field.kind === "ref") {
    const opts: Option[] =
      field.kind === "enum" ? (field.options ?? []).map((o) => ({ value: o, label: o })) : (options ?? []);
    control = (
      <NativeSelect {...common}>
        <option value=""></option>
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    );
  } else {
    control = (
      <NativeInput
        {...common}
        type="text"
        autoComplete="off"
        inputMode={field.kind === "int" ? "numeric" : field.kind === "number" ? "decimal" : undefined}
        placeholder={field.kind === "date" ? "YYYY-MM-DD" : undefined}
      />
    );
  }
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.75 }}>
      <Label htmlFor={id}>{fieldLabel(field)}</Label>
      {control}
      {error ? (
        <Typography id={errorId} variant="caption" color="error">
          {error}
        </Typography>
      ) : null}
    </Box>
  );
}
