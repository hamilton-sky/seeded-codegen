import type { ChangeEvent } from "react";
import { Box, FormHelperText, TextField, Typography } from "@mui/material";

interface TextControlProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  type?: "text" | "email" | "search";
  multiline?: boolean;
  small?: boolean;
}

/** A text input (or textarea) with the field's id and test id, and its error under it. */
export function TextControl({ id, label, value, onChange, error, type = "text", multiline, small }: TextControlProps) {
  return (
    <Box>
      <TextField
        id={id}
        label={label}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        error={Boolean(error)}
        fullWidth={!small}
        size={small ? "small" : "medium"}
        multiline={multiline}
        rows={multiline ? 8 : undefined}
        slotProps={{ htmlInput: { "data-testid": id } }}
      />
      {error && (
        <FormHelperText id={`${id}-error`} error>
          {error}
        </FormHelperText>
      )}
    </Box>
  );
}

interface SelectControlProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  error?: string;
  small?: boolean;
  anyLabel?: string;
}

/** A native select: an empty first option, then one option per value. */
export function SelectControl({ id, label, value, onChange, options, error, small, anyLabel = "" }: SelectControlProps) {
  return (
    <Box sx={{ minWidth: small ? 200 : undefined }}>
      <Typography component="label" htmlFor={id} variant="body2" sx={{ display: "block", mb: 0.5, color: "text.secondary" }}>
        {label}
      </Typography>
      <Box
        component="select"
        id={id}
        data-testid={id}
        aria-invalid={error ? true : undefined}
        value={value}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange(event.target.value)}
        sx={{
          font: "inherit",
          width: "100%",
          p: small ? 1 : 1.5,
          borderRadius: 1,
          border: 1,
          borderColor: error ? "error.main" : "divider",
          bgcolor: "background.paper",
          color: "text.primary",
        }}
      >
        <option value="">{anyLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Box>
      {error && (
        <FormHelperText id={`${id}-error`} error>
          {error}
        </FormHelperText>
      )}
    </Box>
  );
}
