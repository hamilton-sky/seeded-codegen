import type { ChangeEvent, ReactNode } from "react";
import { Alert, Box, Skeleton, Typography, type SxProps, type Theme } from "@mui/material";
import { fieldLabel, type FieldDef, type ResourceDef } from "./lib/resources.ts";

export const labelSx: SxProps<Theme> = {
  display: "block",
  mb: 0.5,
  fontSize: 14,
  color: "text.secondary",
};

export const inputSx: SxProps<Theme> = {
  width: "100%",
  boxSizing: "border-box",
  px: 1.5,
  py: 1,
  border: 1,
  borderColor: "divider",
  borderRadius: 1,
  bgcolor: "background.paper",
  color: "text.primary",
  font: "inherit",
  outline: "none",
  "&:focus": { borderColor: "primary.main" },
  "&[aria-invalid='true']": { borderColor: "error.main" },
};

// Shown while a page waits for its data.
export function LoadingBlock() {
  return (
    <Box aria-busy="true" sx={{ py: 2 }}>
      <Skeleton variant="rounded" height={44} />
      <Skeleton variant="rounded" height={44} sx={{ mt: 1 }} />
      <Skeleton variant="rounded" height={44} sx={{ mt: 1 }} />
    </Box>
  );
}

export function ErrorAlert({ testId, message }: { testId: string; message: string }) {
  return (
    <Alert severity="error" data-testid={testId} sx={{ mb: 2 }}>
      {message}
    </Alert>
  );
}

export function errorText(error: unknown): string {
  if (!error) return "";
  return error instanceof Error ? error.message : String(error);
}

export function FieldControl(props: {
  field: FieldDef;
  id: string;
  value: string;
  error?: string;
  lookups: Record<string, Record<string, string>>;
  onChange: (value: string) => void;
}) {
  const { field, id, value, error, lookups, onChange } = props;
  const invalid = Boolean(error);
  let control: ReactNode;
  if (field.kind === "ref") {
    const options = Object.entries(lookups[field.ref ?? ""] ?? {});
    control = (
      <Box
        component="select"
        id={id}
        data-testid={id}
        aria-invalid={invalid}
        value={value}
        onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}
        sx={inputSx}
      >
        <option value=""></option>
        {options.map(([optionId, text]) => (
          <option key={optionId} value={optionId}>
            {text}
          </option>
        ))}
      </Box>
    );
  } else if (field.kind === "longtext") {
    control = (
      <Box
        component="textarea"
        id={id}
        data-testid={id}
        rows={8}
        aria-invalid={invalid}
        value={value}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
        sx={inputSx}
      />
    );
  } else {
    control = (
      <Box
        component="input"
        id={id}
        data-testid={id}
        type="text"
        aria-invalid={invalid}
        value={value}
        onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
        sx={inputSx}
      />
    );
  }
  return (
    <Box>
      <Box component="label" htmlFor={id} sx={labelSx}>
        {fieldLabel(field)}
      </Box>
      {control}
      {error && (
        <Typography id={`${id}-error`} color="error" variant="body2" sx={{ mt: 0.5 }}>
          {error}
        </Typography>
      )}
    </Box>
  );
}

export function FixedField({ id, label, text }: { id: string; label: string; text: string }) {
  return (
    <Box>
      <Box component="span" sx={labelSx}>
        {label}
      </Box>
      <Box id={id} data-testid={id} sx={{ py: 1 }}>
        {text}
      </Box>
    </Box>
  );
}

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export type { ResourceDef };
