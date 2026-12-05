import { useEffect, useRef, type ReactNode } from "react";
import { motion } from "motion/react";
import {
  Alert,
  Box,
  Button,
  Paper,
  Skeleton,
  Stack,
  TextField,
  Typography,
  useTheme,
} from "@mui/material";
import { navigate } from "./router.tsx";

/** "fullName" → "Full name". */
export function labelOf(field: string): string {
  const words = field.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function PageMotion({ children, k }: { children: ReactNode; k: string }) {
  return (
    <motion.div
      key={k}
      initial={{ opacity: 0.4, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

export function PageHeader({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  return (
    <Stack
      direction={{ xs: "column", sm: "row" }}
      spacing={1.5}
      sx={{ mb: 2.5, justifyContent: "space-between", alignItems: { xs: "flex-start", sm: "center" } }}
    >
      <Typography variant="h1" component="h1">
        {title}
      </Typography>
      {actions && (
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }} useFlexGap>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}

export function Busy({ rows = 4, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <Box aria-busy="true" aria-label={label} role="progressbar">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={36} sx={{ mb: 1 }} />
      ))}
    </Box>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string | null }) {
  if (!message) return null;
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}>
      <Alert severity="error" data-testid={testId} role="alert" sx={{ mb: 2 }}>
        {message}
      </Alert>
    </motion.div>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
      {children}
    </Paper>
  );
}

export function NavButton({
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
    <Button
      variant={variant}
      data-testid={testId}
      href={"/ui" + to}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </Button>
  );
}

/** A <dl> of labels and values: one <dt> followed directly by its <dd>. */
export function DetailList({ testId, items }: { testId: string; items: [string, ReactNode][] }) {
  return (
    <Box
      component="dl"
      data-testid={testId}
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", sm: "180px 1fr" },
        columnGap: 3,
        rowGap: { xs: 0.25, sm: 1.5 },
        m: 0,
        "& dt": { color: "text.secondary", fontWeight: 600, mt: { xs: 1.25, sm: 0 } },
        "& dd": { m: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" },
      }}
    >
      {items.map(([label, value]) => [
        <dt key={label + "-t"}>{label}</dt>,
        <dd key={label + "-d"}>{value}</dd>,
      ])}
    </Box>
  );
}

/** A native <dialog> that asks before deleting. */
export function ConfirmDelete({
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
  const theme = useTheme();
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
      style={{
        border: `1px solid ${theme.palette.divider}`,
        borderRadius: 14,
        padding: 0,
        background: theme.palette.background.paper,
        color: theme.palette.text.primary,
        maxWidth: 420,
        width: "calc(100% - 32px)",
      }}
    >
      <Box sx={{ p: 3 }}>
        <Typography variant="h2" component="h2" sx={{ mb: 1 }}>
          {title}
        </Typography>
        <Typography sx={{ mb: 3, color: "text.secondary" }}>{message}</Typography>
        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
          <Button onClick={onCancel}>Cancel</Button>
          <Button color="error" variant="contained" data-testid={testId} disabled={busy} onClick={onConfirm}>
            Delete
          </Button>
        </Stack>
      </Box>
    </dialog>
  );
}

export interface FieldSpec {
  name: string;
  label?: string;
  kind: "text" | "email" | "textarea" | "select" | "fixed";
  options?: { value: string; label: string }[];
  helper?: string;
  /** For "fixed": the value shown. */
  shown?: string;
}

/** One form control, with the ids and test ids the UI contract asks for. */
export function FormField({
  path,
  spec,
  value,
  error,
  onChange,
}: {
  path: string;
  spec: FieldSpec;
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  const id = `${path}-field-${spec.name}`;
  const label = spec.label ?? labelOf(spec.name);
  if (spec.kind === "fixed") {
    return (
      <Box>
        <Typography component="div" variant="caption" sx={{ color: "text.secondary", fontWeight: 600 }}>
          {label}
        </Typography>
        <Typography id={id} data-testid={id}>
          {spec.shown ?? value}
        </Typography>
      </Box>
    );
  }
  const errorId = `${id}-error`;
  const helperId = `${id}-helper`;
  const select = spec.kind === "select";
  return (
    <TextField
      id={id}
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={Boolean(error)}
      helperText={error ?? spec.helper}
      fullWidth
      type={spec.kind === "email" ? "email" : "text"}
      multiline={spec.kind === "textarea"}
      minRows={spec.kind === "textarea" ? 4 : undefined}
      select={select}
      slotProps={{
        select: select ? { native: true } : undefined,
        inputLabel: select ? { shrink: true } : undefined,
        htmlInput: {
          "data-testid": id,
          "aria-invalid": error ? "true" : "false",
          "aria-describedby": error ? errorId : spec.helper ? helperId : undefined,
        },
        formHelperText: { id: error ? errorId : helperId },
      }}
    >
      {select
        ? [
            <option key="" value="" />,
            ...(spec.options ?? []).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            )),
          ]
        : undefined}
    </TextField>
  );
}
