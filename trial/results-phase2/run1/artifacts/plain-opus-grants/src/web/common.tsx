import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import {
  Box,
  Button,
  Chip,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
  useTheme,
} from "@mui/material";
import { motion } from "motion/react";
import type { Row } from "./api.ts";
import { AppLink } from "./router.tsx";
import { formatValue } from "./resources.ts";
import type { FieldDef, ResourceDef } from "./resources.ts";

export function Busy({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-live="polite" sx={{ py: 1 }}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={36} sx={{ mb: 1 }} />
      ))}
    </Box>
  );
}

export function PageHeader(props: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      spacing={2}
      sx={{ mb: 3, alignItems: { xs: "flex-start", sm: "flex-end" }, justifyContent: "space-between" }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h4" component="h1" sx={{ wordBreak: "break-word" }}>
          {props.title}
        </Typography>
        {props.subtitle ? (
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {props.subtitle}
          </Typography>
        ) : null}
      </Box>
      {props.actions ? (
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
          {props.actions}
        </Stack>
      ) : null}
    </Stack>
  );
}

export function Surface({ children }: { children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
      {children}
    </Paper>
  );
}

const statusColors: Record<string, "default" | "primary" | "secondary" | "success" | "error" | "warning" | "info"> = {
  draft: "default",
  submitted: "info",
  "in-review": "warning",
  funded: "success",
  declined: "error",
  withdrawn: "default",
};

export function StatusChip({ status }: { status: string }) {
  return <Chip size="small" label={status} color={statusColors[status] ?? "default"} variant="outlined" />;
}

export function CellValue({ field, value, refLabels }: { field: FieldDef; value: unknown; refLabels?: Map<string, string> }) {
  const text = formatValue(field, value, refLabels);
  if (field.status && text) return <StatusChip status={text} />;
  return <>{text}</>;
}

/** The table of a resource's rows: first column links to the detail page. */
export function DataTable(props: {
  def: ResourceDef;
  rows: Row[];
  refLabels?: Map<string, string>;
  omitField?: string;
}) {
  const { def, rows, refLabels } = props;
  const others = def.fields.filter(
    (f) => f.kind !== "longtext" && f.name !== def.displayField && f.name !== props.omitField,
  );
  const first: FieldDef | null = def.fields.find((f) => f.name === def.displayField) ?? null;
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
    <Paper variant="outlined" sx={{ borderRadius: 3, overflowX: "auto" }}>
      <Table data-testid={`${def.path}-table`} size="small">
        <TableHead>
          <TableRow>
            <TableCell>{first ? first.label : "Id"}</TableCell>
            {others.map((f) => (
              <TableCell key={f.name}>{f.label}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} data-testid={`${def.path}-row-${row.id}`} hover>
              <TableCell>
                <AppLink to={`/${def.path}/${row.id}`}>{first ? formatValue(first, row[first.name]) : row.id}</AppLink>
              </TableCell>
              {others.map((f) => (
                <TableCell key={f.name}>
                  <CellValue field={f} value={row[f.name]} refLabels={refLabels} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Paper>
    </motion.div>
  );
}

/** A native <dialog> asking to confirm a delete. */
export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  message: string;
  confirmTestId: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const theme = useTheme();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (props.open && !dialog.open) dialog.showModal();
    if (!props.open && dialog.open) dialog.close();
  }, [props.open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onCancel={(e) => {
        e.preventDefault();
        props.onCancel();
      }}
      style={{
        border: `1px solid ${theme.palette.divider}`,
        borderRadius: 14,
        padding: 24,
        maxWidth: 420,
        width: "calc(100% - 32px)",
        background: theme.palette.background.paper,
        color: theme.palette.text.primary,
        boxShadow: theme.shadows[8],
      }}
    >
      <Typography id="confirm-title" variant="h6" component="h2" sx={{ mb: 1 }}>
        {props.title}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        {props.message}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
        <Button onClick={props.onCancel} disabled={props.busy}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          data-testid={props.confirmTestId}
          onClick={props.onConfirm}
          disabled={props.busy}
        >
          Delete
        </Button>
      </Stack>
    </dialog>
  );
}
