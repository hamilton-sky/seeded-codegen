import { Fragment, type ChangeEvent, type ReactNode } from "react";
import { Alert, Box, Button, FormLabel, Paper, Skeleton, Stack, Typography } from "@mui/material";

export const txt = (value: unknown): string => (value === null || value === undefined ? "" : String(value));

const controlSx = {
  width: "100%",
  boxSizing: "border-box",
  minHeight: 34,
  px: 1.25,
  py: 0.75,
  borderRadius: 1,
  border: 1,
  borderColor: "divider",
  bgcolor: "background.default",
  color: "text.primary",
  font: "inherit",
  fontSize: 14,
  outline: "none",
  "&:focus": { borderColor: "primary.main" },
  "&[aria-invalid='true']": { borderColor: "error.main" },
} as const;

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <Stack spacing={0.5} sx={{ minWidth: 0, flex: "1 1 200px" }}>
      <FormLabel htmlFor={id} sx={{ fontSize: 12, color: "text.secondary" }}>
        {label}
      </FormLabel>
      {children}
      {error ? (
        <Typography id={`${id}-error`} variant="caption" color="error">
          {error}
        </Typography>
      ) : null}
    </Stack>
  );
}

export function TextControl(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
}) {
  return (
    <Field id={props.id} label={props.label} error={props.error}>
      <Box
        component="input"
        id={props.id}
        data-testid={props.id}
        type="text"
        value={props.value}
        aria-invalid={props.error ? "true" : "false"}
        onChange={(event: ChangeEvent<HTMLInputElement>) => props.onChange(event.target.value)}
        sx={controlSx}
      />
    </Field>
  );
}

export function SelectControl(props: {
  id: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  error?: string;
}) {
  return (
    <Field id={props.id} label={props.label} error={props.error}>
      <Box
        component="select"
        id={props.id}
        data-testid={props.id}
        value={props.value}
        aria-invalid={props.error ? "true" : "false"}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => props.onChange(event.target.value)}
        sx={controlSx}
      >
        <option value=""></option>
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Box>
    </Field>
  );
}

export function Banner({ testId, message }: { testId: string; message: string }) {
  return (
    <Alert severity="error" data-testid={testId} sx={{ mb: 2 }}>
      {message}
    </Alert>
  );
}

export function LoadingBlock() {
  return (
    <Box aria-busy="true" sx={{ py: 1 }}>
      <Skeleton variant="rectangular" height={120} />
    </Box>
  );
}

export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1} sx={{ mb: 2, flexWrap: "wrap" }}>
      <Typography variant="h5" component="h1">
        {title}
      </Typography>
      <Stack direction="row" spacing={1} alignItems="center">
        {actions}
      </Stack>
    </Stack>
  );
}

export function Details({ testId, rows }: { testId: string; rows: [string, string][] }) {
  return (
    <Box
      component="dl"
      data-testid={testId}
      sx={{
        display: "grid",
        gridTemplateColumns: "max-content 1fr",
        columnGap: 3,
        rowGap: 1,
        m: 0,
        p: 2,
        border: 1,
        borderColor: "divider",
        borderRadius: 1,
        bgcolor: "background.paper",
      }}
    >
      {rows.map(([label, value]) => (
        <Fragment key={label}>
          <Box component="dt" sx={{ color: "text.secondary", m: 0 }}>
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

export function ConfirmDialog(props: {
  open: boolean;
  testId: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!props.open) {
    return null;
  }
  return (
    <Box
      component="dialog"
      open
      aria-labelledby="confirm-title"
      sx={{
        position: "fixed",
        inset: 0,
        m: "auto",
        p: 3,
        width: "calc(100% - 32px)",
        maxWidth: 420,
        height: "fit-content",
        border: 1,
        borderColor: "divider",
        borderRadius: 2,
        bgcolor: "background.paper",
        color: "text.primary",
        "&::backdrop": { bgcolor: "rgba(0, 0, 0, 0.55)" },
      }}
    >
      <Typography id="confirm-title" variant="h6" component="h2" gutterBottom>
        Delete this row?
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        This cannot be undone.
      </Typography>
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button variant="outlined" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button variant="contained" color="error" data-testid={props.testId} disabled={props.busy} onClick={props.onConfirm}>
          Delete
        </Button>
      </Stack>
    </Box>
  );
}

export function TableFrame({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" data-testid={testId} sx={{ overflowX: "auto" }}>
      {children}
    </Paper>
  );
}
