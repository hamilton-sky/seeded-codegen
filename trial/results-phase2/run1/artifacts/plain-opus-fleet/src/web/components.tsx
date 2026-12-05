import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { create } from "zustand";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormHelperText from "@mui/material/FormHelperText";
import Paper from "@mui/material/Paper";
import Skeleton from "@mui/material/Skeleton";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { motion } from "motion/react";

/* ---------- validation helpers ---------- */

export const NUMBER_RE = /^-?\d+(\.\d+)?$/;
export const INT_RE = /^-?\d+$/;

/* ---------- form drafts (UI state only, one small store per form) ---------- */

export type Draft = Record<string, string>;

interface DraftState {
  drafts: Record<string, Draft>;
  setField: (key: string, base: Draft, field: string, value: string) => void;
  clear: (key: string) => void;
}

export function createDraftStore() {
  return create<DraftState>((set) => ({
    drafts: {},
    setField: (key, base, field, value) =>
      set((s) => ({ drafts: { ...s.drafts, [key]: { ...(s.drafts[key] ?? base), [field]: value } } })),
    clear: (key) =>
      set((s) => {
        const next = { ...s.drafts };
        delete next[key];
        return { drafts: next };
      }),
  }));
}

/* ---------- layout pieces ---------- */

export function Row({
  children,
  alignItems,
  justifyContent,
  flexWrap,
  gap = 1,
  sx,
  component = "div",
  ...rest
}: {
  children: ReactNode;
  alignItems?: string;
  justifyContent?: string;
  flexWrap?: string;
  gap?: number;
  sx?: Record<string, unknown>;
  component?: "div" | "nav";
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  return (
    <Box component={component} sx={{ display: "flex", flexDirection: "row", alignItems, justifyContent, flexWrap, gap, ...sx }} {...rest}>
      {children}
    </Box>
  );
}

export function PageHeader({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  return (
    <Row alignItems="center" justifyContent="space-between" flexWrap="wrap" sx={{ mb: 2 }}>
      <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      {actions && <Row flexWrap="wrap">{actions}</Row>}
    </Row>
  );
}

export function Busy({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={34} />
      ))}
    </Box>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      <Alert severity="error" data-testid={testId} role="alert" sx={{ mb: 2 }}>
        {message}
      </Alert>
    </motion.div>
  );
}

export function Surface({ children }: { children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
      {children}
    </Paper>
  );
}

export function DescriptionList({ testId, pairs }: { testId: string; pairs: [string, ReactNode][] }) {
  return (
    <Box
      component="dl"
      data-testid={testId}
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", sm: "max-content 1fr" },
        columnGap: 3,
        rowGap: 1,
        m: 0,
        "& dt": { color: "text.secondary", fontWeight: 500 },
        "& dd": { m: 0, wordBreak: "break-word" },
      }}
    >
      {pairs.map(([label, value]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </Fragment>
      ))}
    </Box>
  );
}

/* ---------- form controls ---------- */

interface FieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
}

export function TextInput({ id, label, value, onChange, error, type = "text" }: FieldProps & { type?: string }) {
  return (
    <Box>
      <TextField
        id={id}
        label={label}
        value={value}
        type={type}
        onChange={(e) => onChange(e.target.value)}
        error={Boolean(error)}
        fullWidth
        size="small"
        slotProps={{
          htmlInput: {
            "data-testid": id,
            "aria-invalid": error ? "true" : "false",
            "aria-describedby": error ? `${id}-error` : undefined,
          },
        }}
      />
      {error && (
        <FormHelperText id={`${id}-error`} error>
          {error}
        </FormHelperText>
      )}
    </Box>
  );
}

export function SelectInput({
  id,
  label,
  value,
  onChange,
  error,
  options,
}: FieldProps & { options: { value: string; label: string }[] }) {
  return (
    <Box>
      <TextField
        id={id}
        label={label}
        value={value}
        select
        onChange={(e) => onChange(e.target.value)}
        error={Boolean(error)}
        fullWidth
        size="small"
        slotProps={{
          select: { native: true },
          inputLabel: { shrink: true },
          htmlInput: {
            id,
            "data-testid": id,
            "aria-invalid": error ? "true" : "false",
            "aria-describedby": error ? `${id}-error` : undefined,
          },
        }}
      >
        <option value=""></option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </TextField>
      {error && (
        <FormHelperText id={`${id}-error`} error>
          {error}
        </FormHelperText>
      )}
    </Box>
  );
}

/* ---------- native confirm dialog ---------- */

export function ConfirmDelete({
  open,
  title,
  onCancel,
  onConfirm,
  testId,
  busy,
}: {
  open: boolean;
  title: string;
  onCancel: () => void;
  onConfirm: () => void;
  testId: string;
  busy: boolean;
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
      onClose={onCancel}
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
        {title}
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        This can't be undone.
      </Typography>
      <Row justifyContent="flex-end">
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="contained" color="error" data-testid={testId} onClick={onConfirm} disabled={busy}>
          Delete
        </Button>
      </Row>
    </Box>
  );
}
