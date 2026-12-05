import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { Alert, Box, Button, LinearProgress, Stack, Typography } from "@mui/material";
import { styled, type Theme } from "@mui/material/styles";
import { motion } from "motion/react";

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Turns zod issues into messages keyed by field name. A problem with no field
// is keyed "".
export function errorsFrom(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.length ? String(issue.path[0]) : "";
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}

export function AlertBox({ testId, error }: { testId: string; error: unknown }) {
  if (!error) return null;
  return (
    <Alert severity="error" data-testid={testId} sx={{ mb: 2 }}>
      {messageOf(error)}
    </Alert>
  );
}

export function Busy() {
  return (
    <Box aria-busy="true" sx={{ py: 4 }}>
      <LinearProgress />
    </Box>
  );
}

export function EmptyState({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <Box data-testid={testId} sx={{ py: 6, textAlign: "center", color: "text.secondary" }}>
      {children}
    </Box>
  );
}

export function PageFrame({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={2} mb={2}>
        <Typography variant="h4" component="h1">
          {title}
        </Typography>
        {actions ? (
          <Stack direction="row" gap={1} flexWrap="wrap">
            {actions}
          </Stack>
        ) : null}
      </Stack>
      {children}
    </motion.div>
  );
}

// A detail page's <dl>: one dt per label, each followed by its dd.
export function DetailList({ testId, rows }: { testId: string; rows: [string, ReactNode][] }) {
  return (
    <Box
      component="dl"
      data-testid={testId}
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", sm: "180px 1fr" },
        columnGap: 2,
        rowGap: 1.5,
        m: 0,
      }}
    >
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <Box component="dt" sx={{ fontWeight: 600, color: "text.secondary" }}>
            {label}
          </Box>
          <Box component="dd" sx={{ m: 0, minWidth: 0, overflowWrap: "anywhere" }}>
            {value}
          </Box>
        </Fragment>
      ))}
    </Box>
  );
}

export function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <Stack spacing={0.5}>
      <Box component="label" htmlFor={id} sx={{ typography: "subtitle2", color: "text.secondary" }}>
        {label}
      </Box>
      {children}
      {error ? (
        <Typography id={`${id}-error`} variant="caption" color="error">
          {error}
        </Typography>
      ) : null}
    </Stack>
  );
}

function controlStyles(theme: Theme) {
  return {
    font: "inherit",
    color: theme.palette.text.primary,
    backgroundColor: theme.palette.background.paper,
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: `${theme.shape.borderRadius}px`,
    padding: "8px 12px",
    minHeight: 40,
    width: "100%",
    boxSizing: "border-box" as const,
    "&:focus-visible": {
      outline: `2px solid ${theme.palette.primary.main}`,
      outlineOffset: 1,
    },
    '&[aria-invalid="true"]': {
      borderColor: theme.palette.error.main,
    },
  };
}

const TextControl = styled("input")(({ theme }) => controlStyles(theme));
const SelectControl = styled("select")(({ theme }) => controlStyles(theme));

export function TextInput({
  id,
  label,
  value,
  onChange,
  error,
  type = "text",
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: string;
  placeholder?: string;
}) {
  return (
    <Field id={id} label={label} error={error}>
      <TextControl
        id={id}
        data-testid={id}
        type={type}
        value={value}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

export function SelectInput({
  id,
  label,
  value,
  onChange,
  error,
  children,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  children: ReactNode;
}) {
  return (
    <Field id={id} label={label} error={error}>
      <SelectControl
        id={id}
        data-testid={id}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </SelectControl>
    </Field>
  );
}

export function MultiSelectInput({
  id,
  label,
  values,
  onChange,
  error,
  children,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  error?: string;
  children: ReactNode;
}) {
  return (
    <Field id={id} label={label} error={error}>
      <SelectControl
        id={id}
        data-testid={id}
        multiple
        value={values}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(Array.from(e.target.selectedOptions, (o) => o.value))}
        style={{ minHeight: 120 }}
      >
        {children}
      </SelectControl>
    </Field>
  );
}

const NativeDialog = styled("dialog")(({ theme }) => ({
  border: "none",
  borderRadius: theme.shape.borderRadius * 2,
  padding: 24,
  maxWidth: 420,
  color: theme.palette.text.primary,
  backgroundColor: theme.palette.background.paper,
  boxShadow: theme.shadows[8],
  "&::backdrop": { backgroundColor: "rgba(0, 0, 0, 0.5)" },
}));

// A native <dialog>, opened with showModal() while `open` is true.
export function ConfirmDialog({
  open,
  title,
  message,
  testId,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  testId: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <NativeDialog ref={ref} onCancel={onCancel}>
      <Typography variant="h6" component="h2" gutterBottom>
        {title}
      </Typography>
      <Typography sx={{ mb: 3 }}>{message}</Typography>
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button onClick={onCancel} disabled={busy}>
          Back
        </Button>
        <Button variant="contained" color="error" data-testid={testId} onClick={onConfirm} disabled={busy}>
          Delete
        </Button>
      </Stack>
    </NativeDialog>
  );
}
