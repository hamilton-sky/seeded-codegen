import { Fragment, useEffect, useRef, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import { motion } from "motion/react";
import {
  AppBar,
  Alert,
  Box,
  Button,
  Chip,
  Container,
  FormControl,
  FormHelperText,
  FormLabel,
  Link as MuiLink,
  NativeSelect,
  Skeleton,
  Stack as MuiStack,
  type StackProps as MuiStackProps,
  TextField,
  Toolbar,
  Typography,
  useTheme,
} from "@mui/material";
import { Link as RouterLink, NavLink, Outlet, useSearchParams } from "react-router";
import type { ZodError } from "zod";
import { useThemeMode } from "./theme.tsx";

type StackExtras = {
  alignItems?: unknown;
  justifyContent?: unknown;
  flexWrap?: unknown;
  mt?: unknown;
  mb?: unknown;
};

/** MUI's Stack, with the layout props it no longer takes directly moved into sx. */
export function Stack({ alignItems, justifyContent, flexWrap, mt, mb, ...rest }: MuiStackProps & StackExtras) {
  // The values are passed through as sx values; the callers only pass strings, numbers or breakpoint objects.
  return <MuiStack {...rest} sx={{ alignItems, justifyContent, flexWrap, mt, mb } as never} />;
}

export const NAV = [
  { path: "speakers", label: "Speakers" },
  { path: "rooms", label: "Rooms" },
  { path: "sessions", label: "Sessions" },
];

export function Layout() {
  const { mode, toggle } = useThemeMode();
  return (
    <Box sx={{ minHeight: "100vh" }}>
      <AppBar position="static" elevation={0}>
        <Toolbar sx={{ gap: 1, flexWrap: "wrap" }}>
          <Typography variant="h6" sx={{ mr: 2 }}>
            Conference planner
          </Typography>
          {NAV.map((item) => (
            <Button
              key={item.path}
              color="inherit"
              data-testid={`nav-${item.path}`}
              component={NavLink}
              to={`/${item.path}`}
              sx={{ "&.active": { fontWeight: 700, textDecoration: "underline" } }}
            >
              {item.label}
            </Button>
          ))}
          <Box sx={{ flexGrow: 1 }} />
          <Button color="inherit" data-testid="theme-toggle" onClick={toggle}>
            {mode === "light" ? "Dark theme" : "Light theme"}
          </Button>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Outlet />
      </Container>
    </Box>
  );
}

/** A page's heading and body, sliding and fading in on each visit. */
export function PageShell({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: "easeOut" }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" spacing={2} mb={3}>
        <Typography variant="h4" component="h1">
          {title}
        </Typography>
        <Stack direction="row" spacing={1} flexWrap="wrap">
          {actions}
        </Stack>
      </Stack>
      {children}
    </motion.div>
  );
}

/** Placeholder shown while a query waits; carries aria-busy until the data arrives. */
export function Busy() {
  return (
    <Box aria-busy="true">
      <Skeleton height={48} />
      <Skeleton height={48} />
      <Skeleton height={48} />
    </Box>
  );
}

export function ErrorAlert({ testid, message }: { testid: string; message: string }) {
  return (
    <Alert severity="error" data-testid={testid} sx={{ mb: 2 }}>
      {message}
    </Alert>
  );
}

export function Pager({ testid, total, pageSize = 20 }: { testid: string; total: number; pageSize?: number }) {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const last = Math.max(1, Math.ceil(total / pageSize));
  const go = (n: number) => {
    const next = new URLSearchParams(params);
    if (n <= 1) next.delete("page");
    else next.set("page", String(n));
    setParams(next);
  };
  return (
    <Stack direction="row" spacing={2} alignItems="center" justifyContent="center" mt={2} data-testid={testid}>
      <Button disabled={page <= 1} onClick={() => go(page - 1)}>
        Previous
      </Button>
      <span className="pf-pagination-status">Page {page}</span>
      <Button disabled={page >= last} onClick={() => go(page + 1)}>
        Next
      </Button>
    </Stack>
  );
}

/** A native dialog, opened and closed by the `open` prop. */
export function ConfirmDialog({
  open,
  title,
  onClose,
  onConfirm,
  confirmTestId,
  pending,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  onConfirm: () => void;
  confirmTestId: string;
  pending: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const theme = useTheme();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      style={{
        border: "none",
        borderRadius: 12,
        padding: 24,
        maxWidth: 420,
        background: theme.palette.background.paper,
        color: theme.palette.text.primary,
        boxShadow: theme.shadows[8],
      }}
    >
      <Typography variant="h6" component="p" gutterBottom>
        {title}
      </Typography>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        This can't be undone.
      </Typography>
      <Stack direction="row" spacing={1} justifyContent="flex-end" mt={2}>
        <Button onClick={() => ref.current?.close()}>Cancel</Button>
        <Button color="error" variant="contained" data-testid={confirmTestId} disabled={pending} onClick={onConfirm}>
          Delete
        </Button>
      </Stack>
    </dialog>
  );
}

/** The label/value list of a detail page: a dl with a dt and dd per row. */
export function DetailList({ testid, rows }: { testid: string; rows: { label: string; value: ReactNode }[] }) {
  return (
    <Box
      component="dl"
      data-testid={testid}
      sx={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: 1.5, columnGap: 3, m: 0 }}
    >
      {rows.map((row) => (
        <Fragment key={row.label}>
          <Box component="dt" sx={{ fontWeight: 600, color: "text.secondary" }}>
            {row.label}
          </Box>
          <Box component="dd" sx={{ m: 0, wordBreak: "break-word" }}>
            {row.value}
          </Box>
        </Fragment>
      ))}
    </Box>
  );
}

export function Markdown({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Box sx={{ "& p": { mt: 0, mb: 1 }, "& p:last-child": { mb: 0 } }}>
      <ReactMarkdown>{text}</ReactMarkdown>
    </Box>
  );
}

export function Chips({ names }: { names: string[] }) {
  return (
    <Stack direction="row" spacing={0.5} flexWrap="wrap">
      {names.map((name, i) => (
        <Chip key={`${name}-${i}`} label={name} size="small" />
      ))}
    </Stack>
  );
}

export function LinkCell({ to, children }: { to: string; children: ReactNode }) {
  return (
    <MuiLink component={RouterLink} to={to} underline="hover">
      {children}
    </MuiLink>
  );
}

/** Splits zod issues into one message per field, and a form-level message for the rest. */
export function fieldErrorsOf(error: ZodError): { fields: Record<string, string>; form: string | null } {
  const fields: Record<string, string> = {};
  let form: string | null = null;
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (key === undefined) form ??= issue.message;
    else fields[String(key)] ??= issue.message;
  }
  return { fields, form };
}

type FieldProps = {
  testid: string;
  label: string;
  error?: string;
  hint?: string;
};

function fieldHelper(testid: string, error: string | undefined, hint: string | undefined) {
  if (error) return <span id={`${testid}-error`}>{error}</span>;
  return hint;
}

export function TextInput({
  testid,
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  ...field
}: FieldProps & { value: string; onChange: (v: string) => void; type?: string; placeholder?: string }) {
  return (
    <TextField
      id={testid}
      label={label}
      value={value}
      type={type}
      fullWidth
      onChange={(e) => onChange(e.target.value)}
      error={!!field.error}
      helperText={fieldHelper(testid, field.error, field.hint)}
      slotProps={{
        htmlInput: {
          "data-testid": testid,
          "aria-invalid": !!field.error,
          placeholder,
        } as React.InputHTMLAttributes<HTMLInputElement>,
      }}
    />
  );
}

export function SelectInput({
  testid,
  label,
  value,
  onChange,
  options,
  ...field
}: FieldProps & { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <FormControl fullWidth error={!!field.error}>
      <FormLabel htmlFor={testid} sx={{ mb: 0.5, fontSize: 12 }}>
        {label}
      </FormLabel>
      <NativeSelect
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputProps={{ id: testid, "data-testid": testid, "aria-invalid": !!field.error } as React.SelectHTMLAttributes<HTMLSelectElement>}
      >
        <option value="" />
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
      {field.error ? (
        <FormHelperText id={`${testid}-error`}>{field.error}</FormHelperText>
      ) : (
        field.hint && <FormHelperText>{field.hint}</FormHelperText>
      )}
    </FormControl>
  );
}

/** A native multiple-choice select, for tracks and speakers. */
export function MultiSelectInput({
  testid,
  label,
  values,
  onChange,
  options,
  ...field
}: FieldProps & { values: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[] }) {
  const theme = useTheme();
  return (
    <FormControl fullWidth error={!!field.error}>
      <FormLabel htmlFor={testid} sx={{ mb: 0.5, fontSize: 12 }}>
        {label}
      </FormLabel>
      <select
        id={testid}
        data-testid={testid}
        aria-invalid={!!field.error}
        multiple
        value={values}
        onChange={(e) => onChange(Array.from(e.target.selectedOptions, (o) => o.value))}
        style={{
          width: "100%",
          minHeight: 132,
          padding: 8,
          font: "inherit",
          color: theme.palette.text.primary,
          background: theme.palette.background.paper,
          border: `1px solid ${field.error ? theme.palette.error.main : theme.palette.divider}`,
          borderRadius: 4,
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} style={{ padding: "2px 4px" }}>
            {o.label}
          </option>
        ))}
      </select>
      {field.error ? (
        <FormHelperText id={`${testid}-error`}>{field.error}</FormHelperText>
      ) : (
        field.hint && <FormHelperText>{field.hint}</FormHelperText>
      )}
    </FormControl>
  );
}
