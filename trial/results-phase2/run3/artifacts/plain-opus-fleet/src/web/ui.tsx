import { useEffect, useRef, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  FormHelperText,
  Paper,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { motion } from "motion/react";

export function label(field: string): string {
  const s = field
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function show(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0.4, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 2, flexWrap: "wrap", rowGap: 1 }}>
        <Typography variant="h5" component="h1" sx={{ flexGrow: 1, fontWeight: 600 }}>
          {title}
        </Typography>
        {actions}
      </Stack>
      {children}
    </motion.div>
  );
}

export function Busy() {
  return (
    <Box aria-busy="true" aria-label="Loading" sx={{ py: 1 }}>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} height={32} />
      ))}
    </Box>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string }) {
  return (
    <Alert severity="error" data-testid={testId} role="alert" sx={{ mb: 2 }}>
      {message}
    </Alert>
  );
}

export interface Column<T> {
  field: string;
  label?: string;
  render: (row: T) => ReactNode;
  align?: "left" | "right";
}

export function DataTable<T extends { id: string }>({
  path,
  columns,
  rows,
}: {
  path: string;
  columns: Column<T>[];
  rows: T[];
}) {
  return (
    <TableContainer component={Paper} variant="outlined" data-testid={`${path}-table`}>
      <Table size="small">
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell key={c.field} align={c.align} sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                {c.label ?? label(c.field)}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id} hover data-testid={`${path}-row-${r.id}`}>
              {columns.map((c) => (
                <TableCell key={c.field} align={c.align}>
                  {c.render(r)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function DetailList({ path, items }: { path: string; items: [string, ReactNode][] }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      <Box
        component="dl"
        data-testid={`${path}-detail`}
        sx={{
          display: "grid",
          gridTemplateColumns: "max-content 1fr",
          columnGap: 3,
          rowGap: 1,
          m: 0,
          "& dt": { color: "text.secondary", fontWeight: 500 },
          "& dd": { m: 0, wordBreak: "break-all" },
        }}
      >
        {items.map(([k, v]) => [<dt key={`t-${k}`}>{k}</dt>, <dd key={`d-${k}`}>{v}</dd>])}
      </Box>
    </Paper>
  );
}

export function Field({
  path,
  name,
  value,
  onChange,
  error,
  options,
  fieldLabel,
}: {
  path: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  options?: { value: string; label: string }[];
  fieldLabel?: string;
}) {
  const id = `${path}-field-${name}`;
  const input: Record<string, unknown> = { "data-testid": id };
  if (error) {
    input["aria-invalid"] = "true";
    input["aria-describedby"] = `${id}-error`;
  }
  return (
    <Box>
      <TextField
        id={id}
        label={fieldLabel ?? label(name)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        error={!!error}
        select={!!options}
        size="small"
        fullWidth
        type={options ? undefined : "text"}
        slotProps={{
          htmlInput: input,
          inputLabel: { shrink: true },
          select: options ? { native: true } : undefined,
        }}
      >
        {options ? (
          [
            <option key="" value="" />,
            ...options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            )),
          ]
        ) : undefined}
      </TextField>
      {error ? (
        <FormHelperText id={`${id}-error`} error>
          {error}
        </FormHelperText>
      ) : null}
    </Box>
  );
}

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
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 2,
        bgcolor: "background.paper",
        color: "text.primary",
        p: 3,
        minWidth: 300,
        "&::backdrop": { background: "rgba(0,0,0,0.55)" },
      }}
    >
      <Typography variant="h6" sx={{ mb: 1 }}>
        Delete {what}?
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        This can't be undone.
      </Typography>
      <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          color="error"
          variant="contained"
          data-testid={`${path}-confirm-delete`}
          disabled={busy}
          onClick={onConfirm}
        >
          Delete
        </Button>
      </Stack>
    </Box>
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
      spacing={2}
      sx={{ mt: 2, alignItems: "center", justifyContent: "center" }}
      data-testid={`${path}-pagination`}
    >
      <Button size="small" variant="outlined" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <Typography className="pf-pagination-status" variant="body2">
        Page {page} of {Math.max(pages, 1)}
      </Typography>
      <Button size="small" variant="outlined" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </Stack>
  );
}
