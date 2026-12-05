import { Fragment, useEffect, useRef, type ReactNode } from "react";
import { motion } from "motion/react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormHelperText from "@mui/material/FormHelperText";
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
import { useAllRows } from "./api.ts";
import { displayOf, formatValue, labelOf, resourceByPath, type FieldDef, type ResourceDef } from "./resources.ts";
import { Link } from "./router.tsx";

export function Busy({ rows = 4 }: { rows?: number }) {
  return (
    <Box aria-busy="true" aria-label="Loading" sx={{ py: 1 }}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} variant="rounded" height={36} sx={{ mb: 1, opacity: 1 - i * 0.15 }} />
      ))}
    </Box>
  );
}

export function ErrorAlert({ testid, message }: { testid: string; message: string | null | undefined }) {
  if (!message) return null;
  return (
    <Alert severity="error" data-testid={testid} role="alert" sx={{ mb: 2 }}>
      {message}
    </Alert>
  );
}

export function PageHeader({ title, intro, actions }: { title: string; intro?: string; actions?: ReactNode }) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 3, alignItems: { sm: "flex-end" }, justifyContent: "space-between" }}>
      <Box>
        <Typography variant="h4" component="h1">
          {title}
        </Typography>
        {intro && (
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {intro}
          </Typography>
        )}
      </Box>
      {actions && (
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}

export function Reveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: "easeOut", delay }}>
      {children}
    </motion.div>
  );
}

/** Names of referenced rows, by resource path. */
export function useRefNames(fields: FieldDef[]): Record<string, Map<string, string>> {
  const needOrg = fields.some((f) => f.ref === "organisations");
  const needProp = fields.some((f) => f.ref === "proposals");
  const orgs = useAllRows("organisations", needOrg);
  const props = useAllRows("proposals", needProp);
  const toMap = (path: string, rows?: Record<string, unknown>[]) =>
    new Map((rows ?? []).map((r) => [String(r.id), displayOf(resourceByPath[path], r)]));
  return { organisations: toMap("organisations", orgs.data), proposals: toMap("proposals", props.data) };
}

export function RowsTable({
  def,
  rows,
  fields,
}: {
  def: ResourceDef;
  rows: Record<string, unknown>[];
  fields: FieldDef[];
}) {
  const refs = useRefNames(fields);
  return (
    <TableContainer component={Paper} variant="outlined" data-testid={`${def.path}-table`}>
      <Table size="small">
        <TableHead>
          <TableRow>
            {fields.map((f) => (
              <TableCell key={f.name} component="th" sx={{ fontWeight: 600 }}>
                {labelOf(f)}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row, i) => (
            <TableRow
              key={String(row.id)}
              data-testid={`${def.path}-row-${row.id}`}
              hover
              component={motion.tr}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2, delay: Math.min(i, 10) * 0.025 }}
            >
              {fields.map((f, j) => {
                const text = formatValue(f, row[f.name], f.ref ? refs[f.ref] : undefined);
                return (
                  <TableCell key={f.name}>
                    {j === 0 ? <Link to={`/${def.path}/${row.id}`}>{text || String(row.id)}</Link> : text}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function DetailList({ testid, items }: { testid: string; items: { label: string; value: ReactNode }[] }) {
  return (
    <Box
      component="dl"
      data-testid={testid}
      sx={{
        display: "grid",
        gridTemplateColumns: { xs: "1fr", sm: "minmax(140px, 200px) 1fr" },
        columnGap: 3,
        rowGap: 1.25,
        m: 0,
        "& dt": { fontWeight: 600, color: "text.secondary" },
        "& dd": { m: 0, overflowWrap: "anywhere" },
      }}
    >
      {items.map((it) => (
        <Fragment key={it.label}>
          <dt>{it.label}</dt>
          <dd>{it.value}</dd>
        </Fragment>
      ))}
    </Box>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmTestid,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmTestid: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onCancel}
      aria-labelledby="confirm-title"
      style={{ border: "none", padding: 0, background: "transparent", maxWidth: 440, width: "calc(100% - 32px)" }}
    >
      <Paper sx={{ p: 3 }} elevation={8}>
        <Typography id="confirm-title" variant="h6" component="h2" gutterBottom>
          {title}
        </Typography>
        <Typography color="text.secondary">{message}</Typography>
        <Stack direction="row" spacing={1} sx={{ mt: 3, justifyContent: "flex-end" }}>
          <Button onClick={onCancel}>Cancel</Button>
          <Button color="error" variant="contained" data-testid={confirmTestid} disabled={busy} onClick={onConfirm}>
            Delete
          </Button>
        </Stack>
      </Paper>
    </dialog>
  );
}

export function Pagination({
  testid,
  page,
  pageCount,
  onPage,
}: {
  testid: string;
  page: number;
  pageCount: number;
  onPage: (p: number) => void;
}) {
  return (
    <Stack data-testid={testid} direction="row" spacing={2} sx={{ mt: 2, alignItems: "center", justifyContent: "center" }}>
      <Button variant="outlined" size="small" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <Typography className="pf-pagination-status" aria-live="polite">
        Page {page} of {Math.max(pageCount, 1)}
      </Typography>
      <Button variant="outlined" size="small" disabled={page >= pageCount} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </Stack>
  );
}

/** A labelled control with `id`/`data-testid`, an error element and aria-invalid. */
export function Field({
  id,
  label,
  value,
  onChange,
  error,
  type = "text",
  multiline,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  multiline?: boolean;
  options?: { value: string; label: string }[];
}) {
  const errorId = `${id}-error`;
  return (
    <Box>
      <TextField
        id={id}
        label={label}
        value={value}
        type={options ? undefined : type}
        onChange={(e) => onChange(e.target.value)}
        error={Boolean(error)}
        fullWidth
        multiline={multiline}
        rows={multiline ? 10 : undefined}
        select={Boolean(options)}
        slotProps={{
          inputLabel: { shrink: true },
          select: options ? { native: true } : undefined,
          htmlInput: {
            "data-testid": id,
            "aria-describedby": error ? errorId : undefined,
            "aria-invalid": error ? "true" : undefined,
          },
        }}
      >
        {options && <option value=""></option>}
        {options?.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </TextField>
      {error && (
        <FormHelperText id={errorId} error>
          {error}
        </FormHelperText>
      )}
    </Box>
  );
}

/** A small, safe Markdown renderer: headings, lists, quotes, code, emphasis and links. */
export function Markdown({ source }: { source: string }) {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) code.push(lines[i++]);
      i++;
      blocks.push(
        <Box key={key++} component="pre" sx={{ p: 1.5, bgcolor: "action.hover", borderRadius: 1, overflowX: "auto" }}>
          <code>{code.join("\n")}</code>
        </Box>,
      );
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      const level = Math.min(h[1].length + 2, 6);
      blocks.push(
        <Typography key={key++} component={`h${level}` as "h3"} variant={level <= 3 ? "h6" : "subtitle1"} sx={{ mt: 1.5, mb: 0.5 }}>
          {inline(h[2])}
        </Typography>,
      );
      i++;
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, ""));
      const Tag = ordered ? "ol" : "ul";
      blocks.push(
        <Box key={key++} component={Tag} sx={{ my: 1, pl: 3 }}>
          {items.map((it, n) => (
            <li key={n}>{inline(it)}</li>
          ))}
        </Box>,
      );
      continue;
    }
    if (line.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) quote.push(lines[i++].replace(/^>\s?/, ""));
      blocks.push(
        <Box key={key++} component="blockquote" sx={{ my: 1, mx: 0, pl: 2, borderLeft: 3, borderColor: "divider", color: "text.secondary" }}>
          {inline(quote.join(" "))}
        </Box>,
      );
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s+)/.test(lines[i])) para.push(lines[i++]);
    blocks.push(
      <Typography key={key++} component="p" sx={{ my: 0.75 }}>
        {inline(para.join(" "))}
      </Typography>,
    );
  }
  return <Box className="markdown">{blocks}</Box>;
}

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (m[1]) out.push(<code key={k++}>{t.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k++}>{inline(t.slice(2, -2))}</strong>);
    else if (m[3]) out.push(<em key={k++}>{inline(t.slice(1, -1))}</em>);
    else {
      const lm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(t)!;
      const url = /^(https?:|mailto:)/i.test(lm[2]) ? lm[2] : undefined;
      out.push(
        url ? (
          <a key={k++} href={url} target="_blank" rel="noopener noreferrer">
            {lm[1]}
          </a>
        ) : (
          lm[1]
        ),
      );
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
