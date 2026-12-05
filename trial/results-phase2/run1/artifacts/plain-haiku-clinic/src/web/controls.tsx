import type { CSSProperties, ReactNode } from "react";
import { styled, type Theme } from "@mui/material/styles";
import { Typography } from "@mui/material";

const controlStyle = (theme: Theme): CSSProperties => ({
  font: "inherit",
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  borderRadius: 8,
  border: `1px solid ${theme.palette.divider}`,
  background: theme.palette.background.default,
  color: theme.palette.text.primary,
});

/** Native inputs, so the screens carry the exact controls the page objects look for. */
export const TextInput = styled("input")(({ theme }) => ({
  ...controlStyle(theme),
  '&[aria-invalid="true"]': { borderColor: theme.palette.error.main },
  transition: "border-color 150ms ease",
}));

export const SelectInput = styled("select")(({ theme }) => ({
  ...controlStyle(theme),
  '&[aria-invalid="true"]': { borderColor: theme.palette.error.main },
}));

export const TextArea = styled("textarea")(({ theme }) => ({
  ...controlStyle(theme),
  minHeight: 96,
  resize: "vertical",
  '&[aria-invalid="true"]': { borderColor: theme.palette.error.main },
}));

export function FieldLabel({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <Typography component="label" htmlFor={htmlFor} variant="body2" sx={{ display: "block", mb: 0.5, fontWeight: 600 }}>
      {children}
    </Typography>
  );
}
