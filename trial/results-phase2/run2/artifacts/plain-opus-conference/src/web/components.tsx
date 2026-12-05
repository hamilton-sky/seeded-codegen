import {
  Alert,
  Box,
  Button,
  Chip,
  FormControl,
  FormHelperText,
  InputLabel,
  NativeSelect,
  OutlinedInput,
  Paper,
  Skeleton,
  Stack,
  Typography,
} from "@mui/material";
import { motion } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "./router.tsx";

/** "fullName" → "Full name". */
export function labelOf(field: string): string {
  const words = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function Page({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 260, damping: 26 }}
    >
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 3, alignItems: { sm: "center" }, justifyContent: "space-between" }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 600, wordBreak: "break-word" }}>
          {title}
        </Typography>
        {actions ? (
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
            {actions}
          </Stack>
        ) : null}
      </Stack>
      {children}
    </motion.div>
  );
}

export function Busy({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-live="polite" sx={{ py: 1 }}>
      <Typography variant="body2" sx={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
        Loading…
      </Typography>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={36} sx={{ mb: 1 }} />
      ))}
    </Box>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
      <Alert severity="error" data-testid={testId} role="alert" sx={{ mb: 2 }}>
        {message}
      </Alert>
    </motion.div>
  );
}

export function ButtonLink({
  to,
  children,
  testId,
  variant = "contained",
}: {
  to: string;
  children: ReactNode;
  testId?: string;
  variant?: "contained" | "outlined" | "text";
}) {
  return (
    <Button component={Link} to={to} variant={variant} data-testid={testId}>
      {children}
    </Button>
  );
}

export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Box component={Link} to={to} sx={{ color: "primary.main", fontWeight: 500, textDecoration: "none", "&:hover": { textDecoration: "underline" } }}>
      {children}
    </Box>
  );
}

export function Chips({ values }: { values: string[] }) {
  return (
    <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: "wrap" }}>
      {values.map((v) => (
        <Chip key={v} label={v} size="small" />
      ))}
    </Stack>
  );
}

const STATUS_COLORS = { draft: "default", published: "success", cancelled: "error" } as const;
export function StatusChip({ status }: { status: keyof typeof STATUS_COLORS }) {
  return <Chip label={status} size="small" color={STATUS_COLORS[status]} variant={status === "draft" ? "outlined" : "filled"} />;
}

/** Long text clamped to two lines; its full text stays in the cell. */
export function Clamp({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <Box
      component="span"
      title={text}
      sx={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", maxWidth: 320, color: "text.secondary" }}
    >
      {text}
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
          rowGap: { xs: 0.5, sm: 1.5 },
          columnGap: 2,
          "& dt": { color: "text.secondary", fontWeight: 500, fontSize: 14, mt: { xs: 1, sm: 0 } },
          "& dd": { m: 0, wordBreak: "break-word" },
        }}
      >
        {items.map(([label, value]) => [<dt key={`t-${label}`}>{label}</dt>, <dd key={`d-${label}`}>{value}</dd>])}
      </Box>
    </Paper>
  );
}

/** A native <dialog> asking to confirm a delete. */
export function ConfirmDelete({
  path,
  open,
  what,
  busy,
  onConfirm,
  onClose,
}: {
  path: string;
  open: boolean;
  what: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <Box
      component="dialog"
      ref={ref}
      onClose={onClose}
      aria-labelledby={`${path}-confirm-title`}
      sx={{ p: 0, border: "none", bgcolor: "transparent", maxWidth: 440, width: "calc(100% - 32px)", "&::backdrop": { bgcolor: "rgba(0,0,0,0.5)" } }}
    >
      {open ? (
        <motion.div initial={{ opacity: 0, scale: 0.92, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: "spring", stiffness: 320, damping: 24 }}>
          <Paper elevation={8} sx={{ p: 3 }}>
            <Typography id={`${path}-confirm-title`} variant="h6" component="h2" gutterBottom>
              Delete {what}?
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              This can't be undone.
            </Typography>
            <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
              <Button onClick={onClose}>Keep</Button>
              <Button color="error" variant="contained" data-testid={`${path}-confirm-delete`} disabled={busy} onClick={onConfirm}>
                Delete
              </Button>
            </Stack>
          </Paper>
        </motion.div>
      ) : null}
    </Box>
  );
}

interface FieldBase {
  path: string;
  field: string;
  label?: string;
  error?: string;
  hint?: string;
}

function FieldShell({ path, field, label, error, hint, children }: FieldBase & { children: ReactNode }) {
  const id = `${path}-field-${field}`;
  return (
    <FormControl fullWidth error={Boolean(error)}>
      <InputLabel htmlFor={id} shrink>
        {label ?? labelOf(field)}
      </InputLabel>
      {children}
      {error ? (
        <FormHelperText id={`${id}-error`}>{error}</FormHelperText>
      ) : hint ? (
        <FormHelperText>{hint}</FormHelperText>
      ) : null}
    </FormControl>
  );
}

export function TextInput(
  props: FieldBase & {
    value: string;
    onChange: (value: string) => void;
    type?: "text" | "email" | "search";
    multiline?: boolean;
    placeholder?: string;
    list?: string;
  },
) {
  const id = `${props.path}-field-${props.field}`;
  return (
    <FieldShell {...props}>
      <OutlinedInput
        id={id}
        notched
        label={props.label ?? labelOf(props.field)}
        type={props.type ?? "text"}
        value={props.value}
        placeholder={props.placeholder}
        multiline={props.multiline}
        minRows={props.multiline ? 4 : undefined}
        maxRows={props.multiline ? 16 : undefined}
        onChange={(e) => props.onChange(e.target.value)}
        inputProps={{ "data-testid": id, list: props.list }}
      />
    </FieldShell>
  );
}

export function SelectInput(
  props: FieldBase & { value: string; onChange: (value: string) => void; options: { value: string; label: string }[] },
) {
  const id = `${props.path}-field-${props.field}`;
  return (
    <FieldShell {...props}>
      <NativeSelect
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        input={<OutlinedInput notched label={props.label ?? labelOf(props.field)} />}
        inputProps={{ id, "data-testid": id } as object}
      >
        <option value=""></option>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    </FieldShell>
  );
}

export function MultiSelect(
  props: FieldBase & {
    value: string[];
    onChange: (value: string[]) => void;
    options: { value: string; label: string }[];
    testId?: string;
    id?: string;
  },
) {
  const id = props.id ?? `${props.path}-field-${props.field}`;
  return (
    <FormControl fullWidth error={Boolean(props.error)}>
      <InputLabel htmlFor={id} shrink>
        {props.label ?? labelOf(props.field)}
      </InputLabel>
      <NativeSelect
        value={props.value}
        onChange={(e) => {
          const select = e.target as unknown as HTMLSelectElement;
          props.onChange(Array.from(select.selectedOptions, (o) => o.value));
        }}
        input={<OutlinedInput notched label={props.label ?? labelOf(props.field)} />}
        inputProps={{ id, multiple: true, "data-testid": props.testId ?? id, size: Math.min(Math.max(props.options.length, 3), 6) } as object}
        sx={{ "& select": { height: "auto !important", py: 1 } }}
      >
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
      {props.error ? (
        <FormHelperText id={`${id}-error`}>{props.error}</FormHelperText>
      ) : (
        <FormHelperText>{props.hint ?? "Hold Ctrl (or ⌘) to pick several"}</FormHelperText>
      )}
    </FormControl>
  );
}

export function FormCard({
  path,
  onSubmit,
  formError,
  submitLabel,
  busy,
  cancelTo,
  children,
}: {
  path: string;
  onSubmit: () => void;
  formError: string | null;
  submitLabel: "Create" | "Save";
  busy: boolean;
  cancelTo: string;
  children: ReactNode;
}) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, maxWidth: 760 }}>
      <Box
        component="form"
        noValidate
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {formError ? (
          <Alert severity="error" data-testid={`${path}-form-error`} sx={{ mb: 3 }}>
            {formError}
          </Alert>
        ) : null}
        <Stack spacing={3}>{children}</Stack>
        <Stack direction="row" spacing={1} sx={{ mt: 3 }}>
          <Button type="submit" variant="contained" data-testid={`${path}-submit`} disabled={busy}>
            {submitLabel}
          </Button>
          <ButtonLink to={cancelTo} variant="text">
            Back
          </ButtonLink>
        </Stack>
      </Box>
    </Paper>
  );
}
