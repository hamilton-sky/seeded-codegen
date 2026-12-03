import { useEffect, useRef, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { useRefNames } from "./api.ts";
import { Link } from "./router.tsx";
import { columnsOf, fieldLabel, type FieldDef, type ResourceDef, type Row } from "./resources.ts";

/** Names references by their rows' display values. */
export function useRefLookup(def: ResourceDef) {
  const refs = new Set(def.fields.filter((f) => f.kind === "ref").map((f) => f.ref));
  const policies = useRefNames(refs.has("policies") ? "policies" : undefined);
  const claims = useRefNames(refs.has("claims") ? "claims" : undefined);
  const format = (field: FieldDef, value: unknown): string => {
    if (value === null || value === undefined || value === "") return "";
    if (field.kind === "ref") {
      const names = field.ref === "policies" ? policies.names : claims.names;
      return names.get(String(value)) ?? String(value);
    }
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (typeof value === "number") return String(value);
    return String(value);
  };
  return { format, isLoading: policies.isLoading || claims.isLoading };
}

const STATUS_COLORS: Record<string, "default" | "primary" | "secondary" | "success" | "error" | "warning" | "info"> = {
  draft: "default",
  submitted: "info",
  "in-review": "secondary",
  approved: "success",
  denied: "error",
  paid: "primary",
  withdrawn: "default",
  lapsed: "warning",
};

export function Value(props: { field: FieldDef; text: string }) {
  if (props.field.name === "status" && props.text) {
    return <Chip size="small" variant="outlined" color={STATUS_COLORS[props.text] ?? "default"} label={props.text} />;
  }
  return <>{props.text}</>;
}

export function Loading(props: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-live="polite" sx={{ py: 1 }}>
      {Array.from({ length: props.rows ?? 4 }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={36} sx={{ mb: 1, borderRadius: 1.5 }} />
      ))}
    </Box>
  );
}

export function ErrorAlert(props: { testId: string; message: string | null | undefined }) {
  if (!props.message) return null;
  return (
    <Alert severity="error" data-testid={props.testId} role="alert" sx={{ mb: 2 }}>
      {props.message}
    </Alert>
  );
}

export function RowsTable(props: { def: ResourceDef; rows: Row[]; without?: string }) {
  const { def, rows } = props;
  const cols = columnsOf(def, props.without);
  const { format } = useRefLookup(def);
  return (
    <TableContainer component={Paper} variant="outlined" data-testid={`${def.path}-table`}>
      <Table size="small">
        <TableHead>
          <TableRow>
            {cols.map((f) => (
              <TableCell key={f.name} component="th" scope="col">
                {fieldLabel(f)}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} data-testid={`${def.path}-row-${row.id}`} hover>
              {cols.map((f, i) => {
                const text = format(f, row[f.name]);
                return (
                  <TableCell key={f.name}>
                    {i === 0 ? <Link to={`/${def.path}/${row.id}`}>{text || row.id}</Link> : <Value field={f} text={text} />}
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

export function PageHeader(props: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 3, alignItems: { sm: "flex-end" } }}>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="h4" component="h1" sx={{ wordBreak: "break-word" }}>
          {props.title}
        </Typography>
        {props.subtitle && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {props.subtitle}
          </Typography>
        )}
      </Box>
      {props.actions && (
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
          {props.actions}
        </Stack>
      )}
    </Stack>
  );
}

export function Pagination(props: { testId: string; page: number; hasNext: boolean; onMove: (page: number) => void; total: number | null }) {
  return (
    <Stack
      data-testid={props.testId}
      direction="row"
      spacing={2}
      component="nav"
      aria-label="Pages"
      sx={{ mt: 2, alignItems: "center", justifyContent: "flex-end" }}
    >
      <Button variant="outlined" size="small" disabled={props.page <= 1} onClick={() => props.onMove(props.page - 1)}>
        Previous
      </Button>
      <Typography className="pf-pagination-status" variant="body2" aria-live="polite">
        {`Page ${props.page}`}
      </Typography>
      {props.total !== null && (
        <Typography variant="caption" color="text.secondary">
          {props.total} in all
        </Typography>
      )}
      <Button variant="outlined" size="small" disabled={!props.hasNext} onClick={() => props.onMove(props.page + 1)}>
        Next
      </Button>
    </Stack>
  );
}

/** A native <dialog> that asks before deleting. */
export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  message: string;
  confirmTestId: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);
  return (
    <dialog ref={ref} className="confirm-dialog" onClose={props.onClose} onCancel={props.onClose}>
      {props.open && (
        <Paper elevation={0} sx={{ p: 3, minWidth: 320, maxWidth: 440 }}>
          <Typography variant="h6" component="h2" gutterBottom>
            {props.title}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            {props.message}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
            <Button onClick={props.onClose}>Cancel</Button>
            <Button
              variant="contained"
              color="error"
              data-testid={props.confirmTestId}
              disabled={props.busy}
              onClick={props.onConfirm}
            >
              Delete
            </Button>
          </Stack>
        </Paper>
      )}
    </dialog>
  );
}
