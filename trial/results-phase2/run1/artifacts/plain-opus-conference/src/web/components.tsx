import { Fragment, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { motion } from "motion/react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Paper,
  Skeleton,
  Stack,
  TextField,
  Typography,
  type ButtonProps,
} from "@mui/material";
import { linkProps } from "./router.tsx";

export { labelOf } from "../shared/common.ts";

/** Fades a page in; never animates out, so old content never lingers. */
export function Page({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: "easeOut" }}>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 3, alignItems: { sm: "center" }, justifyContent: "space-between" }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 600, wordBreak: "break-word" }}>
          {title}
        </Typography>
        {actions && (
          <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
            {actions}
          </Stack>
        )}
      </Stack>
      {children}
    </motion.div>
  );
}

export function LinkButton({ to, children, ...rest }: { to: string; children: ReactNode } & Omit<ButtonProps<"a">, "href">) {
  return (
    <Button component="a" {...linkProps(to)} {...rest}>
      {children}
    </Button>
  );
}

export function Loading({ rows = 5 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-live="polite" sx={{ py: 1 }}>
      <Typography sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Loading…</Typography>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={36} sx={{ mb: 1 }} />
      ))}
    </Box>
  );
}

export function ErrorAlert({ testId, error }: { testId: string; error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : String(error);
  return (
    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.18 }}>
      <Alert severity="error" data-testid={testId} role="alert" sx={{ mb: 2 }}>
        {message}
      </Alert>
    </motion.div>
  );
}

export function ChipList({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <Box component="span" sx={{ display: "inline-flex", flexWrap: "wrap", gap: 0.5 }}>
      {items.map((t, i) => (
        <Chip key={`${t}-${i}`} label={t} size="small" />
      ))}
    </Box>
  );
}

export function DetailList({ testId, items }: { testId: string; items: [string, ReactNode][] }) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, mb: 3 }}>
      <Box
        component="dl"
        data-testid={testId}
        sx={{
          m: 0,
          display: "grid",
          gridTemplateColumns: { xs: "1fr", sm: "180px 1fr" },
          columnGap: 3,
          rowGap: { xs: 0.5, sm: 1.5 },
          "& dt": { color: "text.secondary", fontWeight: 500, mt: { xs: 1, sm: 0 } },
          "& dd": { m: 0, minWidth: 0, overflowWrap: "anywhere" },
        }}
      >
        {items.map(([label, value]) => (
          <Fragment key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </Fragment>
        ))}
      </Box>
    </Paper>
  );
}

interface FieldProps {
  path: string;
  field: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: "text" | "email" | "url";
  required?: boolean;
  multiline?: boolean;
  helper?: string;
  placeholder?: string;
}

export function FormField({ path, field, label, value, onChange, error, type = "text", required, multiline, helper, placeholder }: FieldProps) {
  const id = `${path}-field-${field}`;
  return (
    <TextField
      id={id}
      label={label}
      value={value}
      required={required}
      onChange={(e) => onChange(e.target.value)}
      error={Boolean(error)}
      helperText={error ? <span id={`${id}-error`}>{error}</span> : helper}
      multiline={multiline}
      minRows={multiline ? 4 : undefined}
      placeholder={placeholder}
      fullWidth
      slotProps={{
        htmlInput: { "data-testid": id, type: multiline ? undefined : type },
        inputLabel: placeholder ? { shrink: true } : undefined,
      }}
    />
  );
}

export function SelectField({
  path,
  field,
  label,
  value,
  onChange,
  options,
  error,
  required,
}: Omit<FieldProps, "type" | "multiline"> & { options: { value: string; label: string }[] }) {
  const id = `${path}-field-${field}`;
  return (
    <TextField
      select
      id={id}
      label={label}
      value={value}
      required={required}
      onChange={(e) => onChange(e.target.value)}
      error={Boolean(error)}
      helperText={error ? <span id={`${id}-error`}>{error}</span> : undefined}
      fullWidth
      slotProps={{ select: { native: true }, htmlInput: { "data-testid": id }, inputLabel: { shrink: true } }}
    >
      <option value=""></option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </TextField>
  );
}

export function MultiSelectField({
  id,
  label,
  value,
  onChange,
  options,
  error,
  helper,
  required,
}: {
  id: string;
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  options: { value: string; label: string }[];
  error?: string;
  helper?: string;
  required?: boolean;
}) {
  return (
    <TextField
      select
      id={id}
      label={label}
      value={value as unknown as string}
      required={required}
      onChange={(e) => {
        const el = e.target as unknown as HTMLSelectElement;
        onChange(Array.from(el.selectedOptions, (o) => o.value));
      }}
      error={Boolean(error)}
      helperText={error ? <span id={`${id}-error`}>{error}</span> : helper}
      fullWidth
      slotProps={{
        select: { native: true, multiple: true },
        htmlInput: { "data-testid": id, size: Math.min(Math.max(options.length, 3), 6), style: { height: "auto" } },
        inputLabel: { shrink: true },
      }}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </TextField>
  );
}

export function FormShell({
  path,
  onSubmit,
  formError,
  submitLabel,
  pending,
  cancelTo,
  children,
}: {
  path: string;
  onSubmit: () => void;
  formError: string | null;
  submitLabel: "Create" | "Save";
  pending: boolean;
  cancelTo: string;
  children: ReactNode;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <Paper variant="outlined" component="form" noValidate onSubmit={submit} sx={{ p: { xs: 2, sm: 3 }, maxWidth: 760 }}>
      {formError && (
        <Alert severity="error" data-testid={`${path}-form-error`} role="alert" sx={{ mb: 2 }}>
          {formError}
        </Alert>
      )}
      <Stack spacing={2.5}>{children}</Stack>
      <Stack direction="row" spacing={1} sx={{ mt: 3 }}>
        <Button type="submit" variant="contained" data-testid={`${path}-submit`} disabled={pending}>
          {submitLabel}
        </Button>
        <LinkButton to={cancelTo} color="inherit">
          Cancel
        </LinkButton>
      </Stack>
    </Paper>
  );
}

/** A native <dialog>, opened modally, asking before a delete. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmTestId,
  pending,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmTestId: string;
  pending: boolean;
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
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="confirm-title"
      sx={{
        border: 0,
        p: 0,
        borderRadius: 2,
        bgcolor: "background.paper",
        color: "text.primary",
        boxShadow: 24,
        width: "min(440px, calc(100vw - 32px))",
        "&::backdrop": { backgroundColor: "rgba(0,0,0,0.5)" },
      }}
    >
      {open && (
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.18 }}>
          <Box sx={{ p: 3 }}>
            <Typography id="confirm-title" variant="h6" sx={{ mb: 1 }}>
              {title}
            </Typography>
            <Typography color="text.secondary">{message}</Typography>
            <Stack direction="row" spacing={1} sx={{ mt: 3, justifyContent: "flex-end" }}>
              <Button onClick={onClose} color="inherit" autoFocus>
                Cancel
              </Button>
              <Button variant="contained" color="error" data-testid={confirmTestId} onClick={onConfirm} disabled={pending}>
                Delete
              </Button>
            </Stack>
          </Box>
        </motion.div>
      )}
    </Box>
  );
}

export function Pagination({ testId, page, pages, onPage }: { testId: string; page: number; pages: number; onPage: (p: number) => void }) {
  return (
    <Stack data-testid={testId} direction="row" spacing={2} sx={{ alignItems: "center", justifyContent: "flex-end", mt: 2 }}>
      <Button variant="outlined" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <Typography className="pf-pagination-status" aria-live="polite">
        Page {page} of {Math.max(pages, 1)}
      </Typography>
      <Button variant="outlined" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </Stack>
  );
}

const STATUS_COLOR = { draft: "default", published: "success", cancelled: "error" } as const;
export function StatusChip({ status }: { status: keyof typeof STATUS_COLOR }) {
  return <Chip size="small" label={status} color={STATUS_COLOR[status]} variant={status === "draft" ? "outlined" : "filled"} />;
}
