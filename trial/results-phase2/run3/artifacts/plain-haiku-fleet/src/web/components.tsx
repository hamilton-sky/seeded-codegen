import { Alert, Box, Button, Skeleton, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";
import { styled, type Theme } from "@mui/material/styles";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
import type { Reading } from "./api";
import { linkProps } from "./router";

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** A value as the UI shows it: empty for null, Yes/No for booleans, the number as written otherwise. */
export function shown(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

const controlStyles = (theme: Theme) => ({
  font: "inherit",
  padding: "7px 10px",
  borderRadius: 6,
  border: `1px solid ${theme.palette.divider}`,
  background: theme.palette.background.paper,
  color: theme.palette.text.primary,
  minWidth: 0,
  maxWidth: "100%",
  "&[aria-invalid='true']": { borderColor: theme.palette.error.main },
  "&:focus-visible": { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 1 },
});

const Input = styled("input")(({ theme }) => controlStyles(theme));
const Select = styled("select")(({ theme }) => controlStyles(theme));
const FieldLabel = styled("label")(({ theme }) => ({ fontSize: 12, color: theme.palette.text.secondary }));
const StyledDialog = styled("dialog")(({ theme }) => ({
  background: theme.palette.background.paper,
  color: theme.palette.text.primary,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: 10,
  padding: 20,
  maxWidth: 420,
  width: "100%",
}));

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1} sx={{ mb: 2, flexWrap: "wrap" }}>
      <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
        {children}
      </Stack>
    </Stack>
  );
}

export function Problem({ testId, error }: { testId: string; error: unknown }) {
  return (
    <Alert severity="error" data-testid={testId} sx={{ mb: 2 }}>
      {errorText(error)}
    </Alert>
  );
}

export function Loading() {
  return (
    <Box aria-busy="true">
      <Skeleton variant="rounded" height={140} />
    </Box>
  );
}

export function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <Stack spacing={0.5} sx={{ mb: 1.5, minWidth: 0 }}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {error ? (
        <Typography id={`${id}-error`} variant="caption" color="error">
          {error}
        </Typography>
      ) : null}
    </Stack>
  );
}

export function TextBox(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  placeholder?: string;
}) {
  return (
    <Field id={props.id} label={props.label} error={props.error}>
      <Input
        id={props.id}
        data-testid={props.id}
        value={props.value}
        placeholder={props.placeholder}
        aria-invalid={props.error ? true : undefined}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </Field>
  );
}

export function SelectBox(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  emptyLabel: string;
  error?: string;
}) {
  return (
    <Field id={props.id} label={props.label} error={props.error}>
      <Select
        id={props.id}
        data-testid={props.id}
        value={props.value}
        aria-invalid={props.error ? true : undefined}
        onChange={(event) => props.onChange(event.target.value)}
      >
        <option value="">{props.emptyLabel}</option>
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function DefinitionList({ testId, rows }: { testId: string; rows: { label: string; value: ReactNode }[] }) {
  return (
    <Box
      component="dl"
      data-testid={testId}
      sx={{ display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 3, rowGap: 0.75, m: 0 }}
    >
      {rows.map((row) => (
        <Fragment key={row.label}>
          <Box component="dt" sx={{ color: "text.secondary" }}>
            {row.label}
          </Box>
          <Box component="dd" sx={{ m: 0 }}>
            {row.value}
          </Box>
        </Fragment>
      ))}
    </Box>
  );
}

export function ConfirmDialog(props: {
  open: boolean;
  message: string;
  confirmTestId: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { open } = props;
  useEffect(() => {
    const dialog = ref.current;
    if (open && dialog && !dialog.open) dialog.showModal();
  }, [open]);
  if (!open) return null;
  return (
    <StyledDialog ref={ref} onClose={props.onCancel}>
      <Typography sx={{ mb: 2 }}>{props.message}</Typography>
      <Stack direction="row" spacing={1} sx={{ justifyContent: "flex-end" }}>
        <Button variant="outlined" color="inherit" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          data-testid={props.confirmTestId}
          disabled={props.busy}
          onClick={props.onConfirm}
        >
          Delete
        </Button>
      </Stack>
    </StyledDialog>
  );
}

/** The readings table. Each row links to the reading; `plates` adds a Van column. */
export function ReadingsTable({ rows, plates }: { rows: Reading[]; plates?: Map<string, string> }) {
  const headers = ["Read at", ...(plates ? ["Van"] : []), "Odometer km", "Litres", "Cost", "Driver"];
  return (
    <Box sx={{ overflowX: "auto" }}>
      <Table size="small" data-testid="readings-table">
        <TableHead>
          <TableRow>
            {headers.map((header) => (
              <TableCell key={header}>{header}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} data-testid={`readings-row-${row.id}`} hover>
              <TableCell>
                <a {...linkProps(`/ui/readings/${row.id}`)}>{row.readAt}</a>
              </TableCell>
              {plates ? <TableCell>{plates.get(row.vanId) ?? row.vanId}</TableCell> : null}
              <TableCell>{row.odometerKm}</TableCell>
              <TableCell>{shown(row.litres)}</TableCell>
              <TableCell>{shown(row.cost)}</TableCell>
              <TableCell>{row.driver}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}
