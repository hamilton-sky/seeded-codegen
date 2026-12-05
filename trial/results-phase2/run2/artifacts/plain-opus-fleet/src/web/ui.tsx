import { useEffect, useRef, type ReactNode } from "react";
import { motion } from "motion/react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { linkClick, show } from "./lib";

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      <Stack direction="row" sx={{ mb: 1.5, gap: 1, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        <Stack direction="row" spacing={1}>
          {actions}
        </Stack>
      </Stack>
      {children}
    </motion.div>
  );
}

export function RouterLink({ to, children, testId }: { to: string; children: ReactNode; testId?: string }) {
  return (
    <Link href={to} onClick={(e) => linkClick(e, to)} data-testid={testId} underline="hover">
      {children}
    </Link>
  );
}

export function Busy({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={30} />
      ))}
    </Box>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string }) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <Alert severity="error" data-testid={testId} role="alert" sx={{ mb: 1.5 }}>
        {message}
      </Alert>
    </motion.div>
  );
}

export interface Column<T> {
  label: string;
  value: (row: T) => ReactNode;
  align?: "right" | "left";
}

export function DataTable<T extends { id: string }>({
  path,
  rows,
  columns,
  href,
}: {
  path: string;
  rows: T[];
  columns: Column<T>[];
  href: (row: T) => string;
}) {
  return (
    <TableContainer component={Paper} variant="outlined" data-testid={`${path}-table`}>
      <Table size="small">
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell key={c.label} align={c.align} sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                {c.label}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row, i) => (
            <motion.tr
              key={row.id}
              data-testid={`${path}-row-${row.id}`}
              className="MuiTableRow-root MuiTableRow-hover"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.15, delay: Math.min(i, 10) * 0.015 }}
            >
              {columns.map((c, ci) => (
                <TableCell key={c.label} align={c.align}>
                  {ci === 0 ? <RouterLink to={href(row)}>{c.value(row)}</RouterLink> : c.value(row)}
                </TableCell>
              ))}
            </motion.tr>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function DetailList({ path, items }: { path: string; items: [string, unknown][] }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Box
        component="dl"
        data-testid={`${path}-detail`}
        sx={{
          m: 0,
          display: "grid",
          gridTemplateColumns: "max-content 1fr",
          columnGap: 3,
          rowGap: 0.75,
          "& dt": { color: "text.secondary", fontWeight: 500 },
          "& dd": { m: 0, wordBreak: "break-all" },
        }}
      >
        {items.map(([label, value]) => (
          <Box key={label} sx={{ display: "contents" }}>
            <dt>{label}</dt>
            <dd>{show(value)}</dd>
          </Box>
        ))}
      </Box>
    </Paper>
  );
}

/** A native <dialog>, shown modal, with the confirm button. */
export function ConfirmDelete({
  path,
  open,
  what,
  busy,
  onCancel,
  onConfirm,
}: {
  path: string;
  open: boolean;
  what: string;
  busy: boolean;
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
    <Box
      component="dialog"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      aria-labelledby={`${path}-delete-title`}
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 2,
        p: 0,
        bgcolor: "background.paper",
        color: "text.primary",
        "&::backdrop": { background: "rgba(0,0,0,0.5)" },
      }}
    >
      <Box sx={{ p: 2.5, minWidth: 300 }}>
        <Typography id={`${path}-delete-title`} variant="h6" sx={{ mb: 1 }}>
          Delete {what}?
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          This can't be undone.
        </Typography>
        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
          <Button onClick={onCancel}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            data-testid={`${path}-confirm-delete`}
            onClick={onConfirm}
            disabled={busy}
          >
            Delete
          </Button>
        </Stack>
      </Box>
    </Box>
  );
}

export function Field({
  path,
  name,
  label,
  value,
  onChange,
  error,
  type = "text",
  placeholder,
  helper,
}: {
  path: string;
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  placeholder?: string;
  helper?: string;
}) {
  const id = `${path}-field-${name}`;
  return (
    <TextField
      id={id}
      label={label}
      value={value}
      type={type}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      error={Boolean(error)}
      helperText={error ?? helper}
      fullWidth
      slotProps={{
        htmlInput: { "data-testid": id, "aria-invalid": error ? "true" : undefined },
        formHelperText: { id: error ? `${id}-error` : `${id}-help` },
        inputLabel: { shrink: true },
      }}
    />
  );
}

export function SelectField({
  path,
  name,
  label,
  value,
  onChange,
  options,
  error,
}: {
  path: string;
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; text: string }[];
  error?: string;
}) {
  const id = `${path}-field-${name}`;
  return (
    <TextField
      id={id}
      select
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={Boolean(error)}
      helperText={error}
      fullWidth
      slotProps={{
        select: { native: true },
        htmlInput: { "data-testid": id, "aria-invalid": error ? "true" : undefined },
        formHelperText: { id: `${id}-error` },
        inputLabel: { shrink: true },
      }}
    >
      <option value=""></option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.text}
        </option>
      ))}
    </TextField>
  );
}

export function FilterInput({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <TextField
      id={id}
      label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      sx={{ minWidth: 150, flex: "1 1 150px" }}
      slotProps={{ htmlInput: { "data-testid": id }, inputLabel: { shrink: true } }}
    />
  );
}

export function Pagination({
  path,
  page,
  pages,
  onPage,
}: {
  path: string;
  page: number;
  pages: number;
  onPage: (p: number) => void;
}) {
  return (
    <Stack
      direction="row"
      spacing={1.5}
      data-testid={`${path}-pagination`}
      sx={{ mt: 1.5, alignItems: "center", justifyContent: "flex-end" }}
      component="nav"
      aria-label="Pagination"
    >
      <Button size="small" variant="outlined" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <Typography className="pf-pagination-status" variant="body2" aria-live="polite">
        Page {page} of {Math.max(pages, 1)}
      </Typography>
      <Button size="small" variant="outlined" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </Stack>
  );
}
