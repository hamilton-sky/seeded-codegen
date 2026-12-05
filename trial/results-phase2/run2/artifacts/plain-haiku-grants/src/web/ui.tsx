import { Alert, Box, Button, Skeleton, Stack, Typography } from '@mui/material';
import { motion } from 'motion/react';
import { Fragment, useEffect, useRef, type ChangeEvent, type ReactNode } from 'react';
import type { ZodError } from 'zod';

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={2} sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1">
          {title}
        </Typography>
        <Stack direction="row" gap={1} flexWrap="wrap">
          {actions}
        </Stack>
      </Stack>
      {children}
    </motion.div>
  );
}

export function Busy() {
  return (
    <Box aria-busy="true" sx={{ py: 1 }}>
      <Skeleton height={44} />
      <Skeleton height={44} />
      <Skeleton height={44} />
    </Box>
  );
}

export function ErrorAlert({ testid, error }: { testid: string; error: unknown }) {
  const message = error instanceof Error ? error.message : 'Something went wrong';
  return (
    <Alert severity="error" data-testid={testid} sx={{ mb: 2 }}>
      {message}
    </Alert>
  );
}

export function FormError({ testid, message }: { testid: string; message: string }) {
  return (
    <Alert severity="error" data-testid={testid} sx={{ mb: 2 }}>
      {message}
    </Alert>
  );
}

export function DetailList({ testid, rows }: { testid: string; rows: [string, ReactNode][] }) {
  return (
    <Box
      component="dl"
      data-testid={testid}
      sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 3, rowGap: 1.5, m: 0, mb: 3 }}
    >
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <Box component="dt" sx={{ fontWeight: 600, m: 0 }}>
            {label}
          </Box>
          <Box component="dd" sx={{ m: 0 }}>
            {value}
          </Box>
        </Fragment>
      ))}
    </Box>
  );
}

export function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <Stack gap={0.5} sx={{ mb: 2 }}>
      <label htmlFor={id}>
        <Typography variant="subtitle2" component="span">
          {label}
        </Typography>
      </label>
      {children}
      {error ? (
        <Typography id={`${id}-error`} variant="caption" color="error">
          {error}
        </Typography>
      ) : null}
    </Stack>
  );
}

// The control's id and data-testid are both the field's name, e.g. `proposals-field-title`.
export function TextInput({
  id,
  label,
  value,
  onChange,
  error,
  multiline = false,
  type = 'text',
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  multiline?: boolean;
  type?: 'text' | 'search';
}) {
  const ariaInvalid: 'true' | 'false' = error ? 'true' : 'false';
  const shared = { id, value, className: 'input', 'aria-invalid': ariaInvalid, 'data-testid': id };
  return (
    <Field id={id} label={label} error={error}>
      {multiline ? (
        <textarea {...shared} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input type={type} {...shared} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

export function SelectInput({
  id,
  label,
  value,
  onChange,
  options,
  emptyLabel = '',
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  emptyLabel?: string;
  error?: string;
}) {
  const ariaInvalid: 'true' | 'false' = error ? 'true' : 'false';
  return (
    <Field id={id} label={label} error={error}>
      <select
        id={id}
        data-testid={id}
        className="input"
        value={value}
        aria-invalid={ariaInvalid}
        onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}
      >
        <option value="">{emptyLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

// A native <dialog>, opened with showModal(). Only the confirm button deletes.
export function ConfirmDialog({
  open,
  title,
  confirmTestid,
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  confirmTestid: string;
  busy?: boolean;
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
    <dialog ref={ref} onClose={onCancel}>
      <Typography variant="h6" component="p">
        {title}
      </Typography>
      <Stack direction="row" gap={1} justifyContent="flex-end" sx={{ mt: 2 }}>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="contained" color="error" data-testid={confirmTestid} disabled={busy} onClick={onConfirm}>
          Delete
        </Button>
      </Stack>
    </dialog>
  );
}

// Maps zod issues to the first message for each field name.
export function fieldErrors(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !(key in out)) out[key] = issue.message;
  }
  return out;
}
