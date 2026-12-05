import { useEffect, useRef, type ReactNode } from "react";
import { motion } from "motion/react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Typography from "@mui/material/Typography";
import { Link } from "../lib/router.tsx";

/** A page that fades in gently. */
export function Page({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
      <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 2, mb: 2.5, flexWrap: "wrap" }}>
        <Typography variant="h1" component="h1">
          {title}
        </Typography>
        {actions ? <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>{actions}</Stack> : null}
      </Stack>
      {children}
    </motion.div>
  );
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-live="polite" sx={{ py: 1 }}>
      <Typography sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Loading…</Typography>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={36} sx={{ mb: 1 }} />
      ))}
    </Box>
  );
}

/** A thin bar while a list refreshes; marked busy so nobody reads stale rows. */
export function FetchBar({ active }: { active: boolean }) {
  return (
    <Box sx={{ height: 4, mb: 1 }} aria-busy={active ? "true" : undefined}>
      {active ? <LinearProgress sx={{ borderRadius: 2 }} /> : null}
    </Box>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string }) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
      <Alert severity="error" data-testid={testId} role="alert" sx={{ mb: 2 }}>
        {message}
      </Alert>
    </motion.div>
  );
}

export interface Column<T> {
  label: string;
  cell: (row: T) => ReactNode;
}

export function DataTable<T extends { id: string }>({
  path,
  columns,
  rows,
  detailPath,
}: {
  path: string;
  columns: Column<T>[];
  rows: T[];
  detailPath: (row: T) => string;
}) {
  return (
    <TableContainer component={Paper} variant="outlined">
      <Table data-testid={`${path}-table`} size="small">
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell key={c.label} component="th" sx={{ fontWeight: 650, whiteSpace: "nowrap" }}>
                {c.label}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} hover data-testid={`${path}-row-${row.id}`}>
              {columns.map((c, i) => (
                <TableCell key={c.label}>
                  {i === 0 ? (
                    <Box component={Link} to={detailPath(row)} sx={{ color: "primary.main", fontWeight: 600, textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>
                      {c.cell(row)}
                    </Box>
                  ) : (
                    c.cell(row)
                  )}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function EmptyState({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" data-testid={testId} sx={{ p: 4, textAlign: "center", color: "text.secondary" }}>
      {children}
    </Paper>
  );
}

export function DetailList({ testId, items }: { testId: string; items: [string, ReactNode][] }) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, mb: 2 }}>
      <Box
        component="dl"
        data-testid={testId}
        sx={{
          m: 0,
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "minmax(140px, max-content) 1fr" },
          columnGap: 3,
          rowGap: { xs: 0.25, sm: 1.25 },
          "& dt": { color: "text.secondary", fontWeight: 600, fontSize: "0.875rem", mt: { xs: 1, sm: 0 } },
          "& dd": { m: 0, overflowWrap: "anywhere", whiteSpace: "pre-wrap" },
        }}
      >
        {items.map(([label, value]) => [<dt key={`t-${label}`}>{label}</dt>, <dd key={`d-${label}`}>{value}</dd>])}
      </Box>
    </Paper>
  );
}

/** A native <dialog> asking to confirm a delete. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmTestId,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmTestId: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <Box
      component="dialog"
      ref={ref}
      onClose={onClose}
      aria-labelledby="confirm-title"
      sx={{
        border: "none",
        p: 0,
        borderRadius: 3,
        bgcolor: "background.paper",
        color: "text.primary",
        boxShadow: 8,
        maxWidth: 420,
        width: "calc(100% - 32px)",
        "&::backdrop": { background: "rgba(5, 25, 40, 0.45)" },
      }}
    >
      <Box sx={{ p: 3 }}>
        <Typography id="confirm-title" variant="h2" component="h2" sx={{ mb: 1 }}>
          {title}
        </Typography>
        <Typography color="text.secondary" sx={{ mb: 3 }}>
          {message}
        </Typography>
        <Stack direction="row" sx={{ gap: 1, justifyContent: "flex-end" }}>
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="contained" color="error" data-testid={confirmTestId} onClick={onConfirm} disabled={busy}>
            Delete
          </Button>
        </Stack>
      </Box>
    </Box>
  );
}
