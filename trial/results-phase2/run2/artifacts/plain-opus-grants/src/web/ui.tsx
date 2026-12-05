import { useEffect, useRef } from "react";
import type { MouseEvent, ReactNode } from "react";
import { createTheme } from "@mui/material/styles";
import {
  Alert,
  Box,
  Button,
  Chip,
  Link as MuiLink,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { formatValue, navigate } from "./lib";
import type { Lookup, Mode, Row } from "./lib";

export const serif = 'Georgia, "Iowan Old Style", "Palatino Linotype", "Times New Roman", serif';

export function makeTheme(mode: Mode) {
  const light = mode === "light";
  return createTheme({
    palette: light
      ? {
          mode: "light",
          primary: { main: "#2f5d50" },
          secondary: { main: "#9a4f2b" },
          background: { default: "#f4efe4", paper: "#fffdf7" },
          text: { primary: "#2b2a26", secondary: "#6b665c" },
          divider: "#e2dac8",
        }
      : {
          mode: "dark",
          primary: { main: "#8cc7b4" },
          secondary: { main: "#e0a07e" },
          background: { default: "#141816", paper: "#1c2220" },
          text: { primary: "#e6ece9", secondary: "#a5b0ab" },
          divider: "#2e3834",
        },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      h4: { fontFamily: serif, fontWeight: 600 },
      h5: { fontFamily: serif, fontWeight: 600 },
      h6: { fontFamily: serif, fontWeight: 600 },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { textTransform: "none", fontWeight: 600 } },
      },
      MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
      MuiTableCell: { styleOverrides: { head: { fontWeight: 700 } } },
    },
  });
}

export function Link({ to, children }: { to: string; children: ReactNode }) {
  return (
    <MuiLink
      href={to}
      underline="hover"
      onClick={(e: MouseEvent<HTMLElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </MuiLink>
  );
}

export function Busy() {
  return (
    <Box aria-busy="true" aria-label="Loading" sx={{ py: 1 }}>
      <Stack spacing={1.5}>
        <Skeleton variant="rounded" height={36} width="45%" />
        <Skeleton variant="rounded" height={160} />
      </Stack>
    </Box>
  );
}

export function PageAlert({ testId, message }: { testId: string; message: string }) {
  return (
    <Alert severity="error" data-testid={testId} variant="outlined">
      {message}
    </Alert>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ alignItems: { sm: "flex-end" }, justifyContent: "space-between" }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h4" component="h1" sx={{ wordBreak: "break-word" }}>
          {title}
        </Typography>
        {subtitle && (
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && (
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}

const statusColors: Record<string, "default" | "info" | "warning" | "success" | "error" | "primary"> = {
  draft: "default",
  submitted: "info",
  "in-review": "warning",
  funded: "success",
  declined: "error",
  withdrawn: "default",
};

export function StatusChip({ status }: { status: string }) {
  return <Chip size="small" variant="outlined" color={statusColors[status] ?? "default"} label={status} />;
}

export type Column = { field: string; label: string; render?: (row: Row, lookup: Lookup) => ReactNode };

export function DataTable({
  path,
  columns,
  rows,
  lookup,
}: {
  path: string;
  columns: Column[];
  rows: Row[];
  lookup: Lookup;
}) {
  return (
    <Paper variant="outlined" sx={{ overflowX: "auto" }}>
      <Table data-testid={`${path}-table`} size="small">
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell key={c.field}>{c.label}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} hover data-testid={`${path}-row-${row.id}`}>
              {columns.map((c, i) => {
                const value = c.render ? c.render(row, lookup) : formatValue(row[c.field]);
                return (
                  <TableCell key={c.field}>
                    {i === 0 ? <Link to={`/ui/${path}/${row.id}`}>{value}</Link> : value}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Paper>
  );
}

/** A native <dialog> that asks before deleting. */
export function ConfirmDelete({
  path,
  open,
  what,
  pending,
  onCancel,
  onConfirm,
}: {
  path: string;
  open: boolean;
  what: string;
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
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      style={{ border: "none", padding: 0, borderRadius: 12, background: "transparent", maxWidth: 440, width: "90vw" }}
    >
      <Paper sx={{ p: 3 }}>
        <Typography variant="h6" component="h2">
          Delete {what}?
        </Typography>
        <Typography color="text.secondary" sx={{ mt: 1 }}>
          This cannot be undone.
        </Typography>
        <Stack direction="row" spacing={1} sx={{ mt: 3, justifyContent: "flex-end" }}>
          <Button onClick={onCancel}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            data-testid={`${path}-confirm-delete`}
            disabled={pending}
            onClick={onConfirm}
          >
            Delete
          </Button>
        </Stack>
      </Paper>
    </dialog>
  );
}
