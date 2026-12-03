import type { ChangeEvent, ReactNode } from 'react';
import { Box, Typography } from '@mui/material';

const control = {
  width: '100%',
  font: 'inherit',
  color: 'text.primary',
  bgcolor: 'background.paper',
  border: 1,
  borderColor: 'divider',
  borderRadius: 1.5,
  px: 1.5,
  py: 1,
  outline: 'none',
  transition: 'border-color 150ms ease',
  '&:focus': { borderColor: 'primary.main' },
  '&[aria-invalid="true"]': { borderColor: 'error.main' },
};

/** A label, its control and the field's own error message. */
export function FieldFrame({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <Box sx={{ mb: 2.5 }}>
      <Typography
        component="label"
        htmlFor={id}
        variant="body2"
        sx={{ display: 'block', mb: 0.75, fontWeight: 600, color: 'text.secondary' }}
      >
        {label}
      </Typography>
      {children}
      {error && (
        <Typography id={`${id}-error`} component="p" variant="caption" color="error" sx={{ mt: 0.5 }}>
          {error}
        </Typography>
      )}
    </Box>
  );
}

type ControlProps = {
  id: string;
  testid: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
};

export function TextBox({ id, testid, value, onChange, error, multiline }: ControlProps & { multiline?: boolean }) {
  if (multiline) {
    return (
      <Box
        component="textarea"
        id={id}
        data-testid={testid}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
        sx={{ ...control, minHeight: 96, resize: 'vertical' }}
      />
    );
  }
  return (
    <Box
      component="input"
      type="text"
      id={id}
      data-testid={testid}
      value={value}
      aria-invalid={error ? true : undefined}
      onChange={(e: ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
      sx={{ ...control, height: 42 }}
    />
  );
}

export function SelectBox({ id, testid, value, onChange, error, children }: ControlProps & { children: ReactNode }) {
  return (
    <Box
      component="select"
      id={id}
      data-testid={testid}
      value={value}
      aria-invalid={error ? true : undefined}
      onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}
      sx={{ ...control, height: 42 }}
    >
      {children}
    </Box>
  );
}
