import { useState, type FormEvent, type ReactNode } from "react";
import type { z } from "zod";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { zodFieldErrors } from "../../shared/common.ts";

export interface Option {
  value: string;
  label: string;
}

export interface FieldDef {
  name: string;
  label: string;
  kind: "text" | "email" | "textarea" | "select" | "number-select";
  required?: boolean;
  options?: Option[];
  placeholder?: string;
  maxLength?: number;
  help?: (value: string) => ReactNode;
}

export type Values = Record<string, string>;

interface DraftState {
  drafts: Record<string, Values>;
  setDraft: (key: string, values: Values) => void;
  clearDraft: (key: string) => void;
}
export type DraftStore = UseBoundStore<StoreApi<DraftState>>;

/** A small store per form page, keeping a form left half done. */
export function createDraftStore(): DraftStore {
  return create<DraftState>((set) => ({
    drafts: {},
    setDraft: (key, values) => set((s) => ({ drafts: { ...s.drafts, [key]: values } })),
    clearDraft: (key) =>
      set((s) => {
        const next = { ...s.drafts };
        delete next[key];
        return { drafts: next };
      }),
  }));
}

/** Turns typed text into the JSON body. Empty optional values are left out on create and cleared on edit. */
export function toPayload(fields: FieldDef[], values: Values, mode: "create" | "edit"): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const raw = values[f.name] ?? "";
    const empty = raw.trim() === "";
    if (f.kind === "number-select") {
      if (!empty) out[f.name] = /^\d+$/.test(raw.trim()) ? Number(raw) : raw;
      continue;
    }
    if (empty) {
      if (f.required) out[f.name] = "";
      else if (mode === "edit") out[f.name] = null;
      continue;
    }
    out[f.name] = f.kind === "textarea" ? raw : raw.trim();
  }
  return out;
}

export function FieldControl({
  path,
  field,
  value,
  error,
  onChange,
}: {
  path: string;
  field: FieldDef;
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  const id = `${path}-field-${field.name}`;
  const isSelect = field.kind === "select" || field.kind === "number-select";
  return (
    <TextField
      id={id}
      label={field.label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={Boolean(error)}
      helperText={error ?? (field.help ? field.help(value) : undefined)}
      fullWidth
      type={field.kind === "email" ? "email" : "text"}
      multiline={field.kind === "textarea"}
      minRows={field.kind === "textarea" ? 4 : undefined}
      select={isSelect}
      placeholder={field.placeholder}
      slotProps={{
        htmlInput: {
          "data-testid": id,
          "aria-invalid": error ? "true" : "false",
          ...(field.maxLength ? { maxLength: field.maxLength } : {}),
          ...(field.required ? { "aria-required": "true" } : {}),
        },
        select: isSelect ? { native: true } : undefined,
        inputLabel: isSelect || field.placeholder ? { shrink: true } : undefined,
        formHelperText: { id: error ? `${id}-error` : `${id}-help` },
      }}
    >
      {isSelect ? (
        <>
          <option value="" />
          {(field.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </>
      ) : null}
    </TextField>
  );
}

/** A create or edit form: checks with the shared zod schema first, then sends. */
export function ResourceForm({
  path,
  mode,
  fields,
  schema,
  values,
  onChange,
  onSubmit,
  pending,
  serverError,
  onCancel,
}: {
  path: string;
  mode: "create" | "edit";
  fields: FieldDef[];
  schema: z.ZodType;
  values: Values;
  onChange: (values: Values) => void;
  onSubmit: (payload: Record<string, unknown>) => void;
  pending: boolean;
  serverError: string | null;
  onCancel: () => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit(e: FormEvent) {
    e.preventDefault();
    const payload = toPayload(fields, values, mode);
    const result = schema.safeParse(payload);
    if (!result.success) {
      setErrors(zodFieldErrors(result.error));
      return;
    }
    setErrors({});
    onSubmit(payload);
  }

  const formError = serverError ?? errors._form ?? null;
  return (
    <Paper variant="outlined" component="form" noValidate onSubmit={submit} sx={{ p: { xs: 2, sm: 3 }, maxWidth: 720 }}>
      <Stack sx={{ gap: 2.5 }}>
        {formError ? (
          <Alert severity="error" data-testid={`${path}-form-error`} role="alert">
            {formError}
          </Alert>
        ) : null}
        {fields.map((f) => (
          <FieldControl
            key={f.name}
            path={path}
            field={f}
            value={values[f.name] ?? ""}
            error={errors[f.name]}
            onChange={(v) => {
              onChange({ ...values, [f.name]: v });
              if (errors[f.name]) setErrors(({ [f.name]: _gone, ...rest }) => rest);
            }}
          />
        ))}
        <Stack direction="row" sx={{ gap: 1 }}>
          <Button type="submit" variant="contained" data-testid={`${path}-submit`} disabled={pending}>
            {mode === "create" ? "Create" : "Save"}
          </Button>
          <Button type="button" onClick={onCancel} disabled={pending}>
            Back
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}
