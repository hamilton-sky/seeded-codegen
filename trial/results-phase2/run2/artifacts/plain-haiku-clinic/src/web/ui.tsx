import { Alert, Box, FormHelperText, Skeleton, Stack, TextField, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { fieldLabel, inputProps } from "./common.ts";
import type { FieldDef, ResourceDef } from "./resources.ts";
import type { RefLists } from "./data.ts";

export function PageFrame({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <Stack spacing={2.5}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" sx={{ gap: 2 }}>
        <Typography variant="h4" component="h1">
          {title}
        </Typography>
        {actions}
      </Stack>
      {children}
    </Stack>
  );
}

export function Loading() {
  return (
    <Stack aria-busy="true" spacing={1.5}>
      <Skeleton variant="rounded" height={44} />
      <Skeleton variant="rounded" height={44} />
      <Skeleton variant="rounded" height={44} />
    </Stack>
  );
}

export function Notice({ testid, children }: { testid: string; children: ReactNode }) {
  return (
    <Alert severity="error" data-testid={testid}>
      {children}
    </Alert>
  );
}

const selectSx = {
  width: "100%",
  font: "inherit",
  color: "text.primary",
  bgcolor: "background.paper",
  border: 1,
  borderColor: "divider",
  borderRadius: 2,
  px: 1.5,
  py: 1.5,
  outline: "none",
  "&:focus": { borderColor: "primary.main" },
  "&[aria-invalid='true']": { borderColor: "error.main" },
};

interface FieldControlProps {
  def: ResourceDef;
  field: FieldDef;
  value: string;
  error?: string;
  readOnly?: boolean;
  onChange?: (value: string) => void;
  refs: RefLists;
}

// One form control, with its label, its id and data-testid on the element that takes input, and its error.
export function FieldControl({ def, field, value, error, readOnly, onChange, refs }: FieldControlProps) {
  const id = `${def.path}-field-${field.name}`;
  const label = fieldLabel(field);
  const invalid = Boolean(error);
  let control: ReactNode;

  if (!readOnly && (field.kind === "enum" || field.kind === "ref")) {
    const options =
      field.kind === "enum"
        ? (field.options ?? []).map((o) => ({ value: o, label: o }))
        : (field.refPath ? refs[field.refPath] : []).map((r) => ({ value: r.id, label: String(r.fullName) }));
    control = (
      <>
        <Typography
          component="label"
          htmlFor={id}
          variant="body2"
          color={invalid ? "error" : "text.secondary"}
          sx={{ display: "block", mb: 0.5 }}
        >
          {label}
        </Typography>
        <Box
          component="select"
          id={id}
          data-testid={id}
          aria-invalid={invalid ? true : undefined}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          sx={selectSx}
        >
          <option value="" />
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Box>
      </>
    );
  } else {
    control = (
      <TextField
        id={id}
        label={label}
        fullWidth
        value={value}
        error={invalid}
        multiline={field.kind === "textarea"}
        minRows={field.kind === "textarea" ? 3 : undefined}
        type={field.kind === "email" ? "email" : "text"}
        onChange={(e) => onChange?.(e.target.value)}
        slotProps={{ htmlInput: inputProps(id, readOnly ? { readOnly: true } : {}) }}
      />
    );
  }

  return (
    <Box>
      {control}
      {invalid && (
        <FormHelperText id={`${id}-error`} error>
          {error}
        </FormHelperText>
      )}
    </Box>
  );
}
