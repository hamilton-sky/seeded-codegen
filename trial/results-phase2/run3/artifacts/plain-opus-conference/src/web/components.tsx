import { useEffect, useRef } from "react";
import type { FormEvent, ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormHelperText from "@mui/material/FormHelperText";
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
import { motion } from "motion/react";
import { linkHandler } from "./router.tsx";

/* ---------- Markdown (safe: builds React elements, never HTML) ---------- */

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(_[^_\s][^_]*_)|(\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyBase}-${i++}`;
    if (m[1]) out.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (m[2] || m[3]) out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (m[4] || m[5]) out.push(<em key={key}>{token.slice(1, -1)}</em>);
    else {
      const close = token.indexOf("](");
      out.push(
        <Link key={key} href={token.slice(close + 2, -1)} target="_blank" rel="noopener noreferrer">
          {token.slice(1, close)}
        </Link>,
      );
    }
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n\s*\n/).filter((b) => b.trim());
  return (
    <Box sx={{ "& > *": { mt: 0, mb: 1 }, "& > *:last-child": { mb: 0 }, "& code": { fontFamily: "monospace", px: 0.5, borderRadius: 0.5, bgcolor: "action.hover" } }}>
      {blocks.map((block, bi) => {
        const lines = block.split("\n");
        const heading = /^(#{1,6})\s+(.*)$/.exec(block.trim());
        if (heading && lines.length === 1) {
          return (
            <Typography key={bi} variant="subtitle1" component="p" sx={{ fontWeight: 700 }}>
              {inline(heading[2], `h${bi}`)}
            </Typography>
          );
        }
        if (block.trim().startsWith("```")) {
          return (
            <Box key={bi} component="pre" sx={{ fontFamily: "monospace", whiteSpace: "pre-wrap", m: 0 }}>
              {block.trim().replace(/^```\w*\n?/, "").replace(/\n?```$/, "")}
            </Box>
          );
        }
        if (lines.every((l) => /^\s*([-*+]|\d+\.)\s+/.test(l))) {
          const ordered = /^\s*\d+\./.test(lines[0]);
          const items = lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-*+]|\d+\.)\s+/, ""), `l${bi}-${li}`)}</li>);
          return ordered ? <ol key={bi}>{items}</ol> : <ul key={bi}>{items}</ul>;
        }
        return (
          <Typography key={bi} variant="body2" component="p">
            {lines.map((l, li) => (
              <span key={li}>
                {li > 0 && <br />}
                {inline(l.replace(/^#{1,6}\s+/, ""), `p${bi}-${li}`)}
              </span>
            ))}
          </Typography>
        );
      })}
    </Box>
  );
}

/* ---------- Page chrome ---------- */

export function PageTransition({ children, id }: { children: ReactNode; id: string }) {
  return (
    <motion.div key={id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}

export function PageHeader({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 3, alignItems: { sm: "center" }, justifyContent: "space-between" }}>
      <Typography variant="h4" component="h1" sx={{ wordBreak: "break-word" }}>
        {title}
      </Typography>
      {actions && (
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}

export function LinkButton({ to, children, testId, variant = "contained" }: { to: string; children: ReactNode; testId?: string; variant?: "contained" | "outlined" | "text" }) {
  return (
    <Button variant={variant} href={to} onClick={linkHandler(to)} data-testid={testId}>
      {children}
    </Button>
  );
}

export function Busy({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={44} />
      ))}
    </Box>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
      <Alert severity="error" data-testid={testId} sx={{ mb: 2 }}>
        {message}
      </Alert>
    </motion.div>
  );
}

export function Chips({ values }: { values: string[] }) {
  return (
    <Box component="span" sx={{ display: "inline-flex", flexWrap: "wrap", gap: 0.5 }}>
      {values.map((v, i) => (
        <Chip key={`${v}-${i}`} label={v} size="small" />
      ))}
    </Box>
  );
}

/* ---------- Tables and detail lists ---------- */

export type Column<T> = { label: string; render: (row: T) => ReactNode; clip?: boolean };

export function DataTable<T extends { id: string }>({
  path,
  rows,
  columns,
  extra,
}: {
  path: string;
  rows: T[];
  columns: Column<T>[];
  extra?: { label: string; render: (row: T) => ReactNode };
}) {
  return (
    <Paper variant="outlined">
    <TableContainer data-testid={`${path}-table`}>
      <Table size="small">
        <TableHead>
          <TableRow>
            {columns.map((c) => (
              <TableCell key={c.label} component="th" sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                {c.label}
              </TableCell>
            ))}
            {extra && <TableCell component="th">{extra.label}</TableCell>}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} data-testid={`${path}-row-${row.id}`} hover>
              {columns.map((c, ci) => (
                <TableCell
                  key={c.label}
                  sx={
                    c.clip
                      ? { maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }
                      : ci === 0
                        ? { minWidth: 140 }
                        : undefined
                  }
                >
                  {c.render(row)}
                </TableCell>
              ))}
              {extra && <TableCell>{extra.render(row)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
    </Paper>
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
          columnGap: 2,
          rowGap: 1.5,
          "& dt": { fontWeight: 600, color: "text.secondary" },
          "& dd": { m: 0, wordBreak: "break-word" },
        }}
      >
        {items.map(([label, value]) => [<dt key={`t-${label}`}>{label}</dt>, <dd key={`d-${label}`}>{value}</dd>])}
      </Box>
    </Paper>
  );
}

/* ---------- Native confirm dialog ---------- */

export function ConfirmDelete({
  path,
  open,
  name,
  busy,
  onCancel,
  onConfirm,
}: {
  path: string;
  open: boolean;
  name: string;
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
    <dialog ref={ref} onClose={onCancel} className="confirm-dialog">
      <Box sx={{ p: 3 }}>
        <Typography variant="h6" component="h2" sx={{ mb: 1 }}>
          Delete {name}?
        </Typography>
        <Typography variant="body2" sx={{ mb: 3 }}>
          This can't be undone.
        </Typography>
        <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant="contained" color="error" onClick={onConfirm} disabled={busy} data-testid={`${path}-confirm-delete`}>
            Delete
          </Button>
        </Stack>
      </Box>
    </dialog>
  );
}

/* ---------- Form controls ---------- */

type FieldBase = { path: string; field: string; label: string; error?: string };

function FieldError({ path, field, error }: FieldBase) {
  if (!error) return null;
  return (
    <FormHelperText error id={`${path}-field-${field}-error`} sx={{ mx: 1.75 }}>
      {error}
    </FormHelperText>
  );
}

export function TextInput(
  props: FieldBase & {
    value: string;
    onChange: (value: string) => void;
    type?: "text" | "email" | "search";
    multiline?: boolean;
    helper?: string;
    placeholder?: string;
  },
) {
  const id = `${props.path}-field-${props.field}`;
  return (
    <Box>
      <TextField
        id={id}
        label={props.label}
        type={props.multiline ? undefined : props.type ?? "text"}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        error={Boolean(props.error)}
        multiline={props.multiline}
        minRows={props.multiline ? 4 : undefined}
        placeholder={props.placeholder}
        fullWidth
        slotProps={{
          htmlInput: {
            "data-testid": id,
            "aria-describedby": props.error ? `${id}-error` : undefined,
          },
          inputLabel: props.placeholder ? { shrink: true } : undefined,
        }}
      />
      <FieldError {...props} />
      {props.helper && !props.error && <FormHelperText sx={{ mx: 1.75 }}>{props.helper}</FormHelperText>}
    </Box>
  );
}

export type Option = { value: string; label: string };

export function SelectInput(
  props: FieldBase & { value: string; onChange: (value: string) => void; options: Option[] },
) {
  const id = `${props.path}-field-${props.field}`;
  return (
    <Box>
      <label htmlFor={id} className="native-label">
        {props.label}
      </label>
      <select
        id={id}
        data-testid={id}
        className="native-select"
        value={props.value}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? `${id}-error` : undefined}
        onChange={(e) => props.onChange(e.target.value)}
      >
        <option value=""></option>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <FieldError {...props} />
    </Box>
  );
}

export function MultiSelectInput(
  props: FieldBase & { value: string[]; onChange: (value: string[]) => void; options: Option[]; idOverride?: string },
) {
  const id = props.idOverride ?? `${props.path}-field-${props.field}`;
  return (
    <Box>
      <label htmlFor={id} className="native-label">
        {props.label}
      </label>
      <select
        id={id}
        data-testid={id}
        className="native-select"
        multiple
        size={Math.min(Math.max(props.options.length, 3), 6)}
        value={props.value}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? `${id}-error` : undefined}
        onChange={(e) => props.onChange(Array.from(e.target.selectedOptions, (o) => o.value))}
      >
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <FieldError {...props} />
      <FormHelperText sx={{ mx: 1.75 }}>Hold Ctrl or ⌘ to pick several.</FormHelperText>
    </Box>
  );
}

export function FormCard({
  path,
  submitLabel,
  formError,
  busy,
  onSubmit,
  onCancel,
  children,
}: {
  path: string;
  submitLabel: "Create" | "Save";
  formError: string | null;
  busy: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
      <form
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        {formError && (
          <Alert severity="error" data-testid={`${path}-form-error`} sx={{ mb: 2 }}>
            {formError}
          </Alert>
        )}
        <Stack spacing={2.5}>{children}</Stack>
        <Stack direction="row" spacing={1} sx={{ mt: 3 }}>
          <Button type="submit" variant="contained" disabled={busy} data-testid={`${path}-submit`}>
            {submitLabel}
          </Button>
          <Button onClick={onCancel}>Cancel</Button>
        </Stack>
      </form>
    </Paper>
  );
}
