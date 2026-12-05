import { useState } from "react";
import type { FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Box, Button, Stack, TextField, Typography } from "@mui/material";
import { create } from "zustand";
import { api, errorMessage } from "./api.ts";
import type { Row } from "./api.ts";
import { Busy, PageHeader, Surface } from "./common.tsx";
import { navigate, useLocation } from "./router.tsx";
import { formatValue, useRefOptions } from "./resources.ts";
import type { FieldDef, ResourceDef } from "./resources.ts";

type Values = Record<string, string>;

/** New-row forms left half done, kept while the user looks elsewhere. */
const useNewDrafts = create<{ drafts: Record<string, Values>; save: (path: string, v: Values) => void; drop: (path: string) => void }>()(
  (set) => ({
    drafts: {},
    save: (path, v) => set((s) => ({ drafts: { ...s.drafts, [path]: v } })),
    drop: (path) =>
      set((s) => {
        const next = { ...s.drafts };
        delete next[path];
        return { drafts: next };
      }),
  }),
);

function formFields(def: ResourceDef) {
  return def.fields.filter((f) => f.form);
}

function initialValues(def: ResourceDef, row: Row | undefined, search: URLSearchParams): Values {
  const values: Values = {};
  for (const f of formFields(def)) {
    const v = row ? row[f.name] : search.get(f.name);
    values[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return values;
}

function buildPayload(def: ResourceDef, values: Values, editing: boolean) {
  const payload: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of formFields(def)) {
    if (editing && f.fixedOnEdit) continue;
    const raw = values[f.name] ?? "";
    if (f.kind === "number") {
      const t = raw.trim();
      if (!t) {
        if (!f.optional) errors[f.name] = `${f.label} is required`;
        else payload[f.name] = null;
        continue;
      }
      if (!/^-?\d+(\.\d+)?$/.test(t)) {
        errors[f.name] = `${f.label} must be a number`;
        continue;
      }
      payload[f.name] = Number(t);
    } else if (f.optional && !raw.trim()) {
      payload[f.name] = null;
    } else {
      payload[f.name] = raw;
    }
  }
  const schema = editing ? def.patchSchema : def.createSchema;
  const result = schema.safeParse(payload);
  let formError: string | null = null;
  if (!result.success) {
    for (const issue of result.error.issues) {
      const key = issue.path.length > 0 ? String(issue.path[0]) : "";
      if (key && formFields(def).some((f) => f.name === key)) {
        if (!errors[key]) errors[key] = issue.message;
      } else if (!formError) formError = issue.message;
    }
  }
  return { payload, errors, formError };
}

function FieldControl(props: {
  def: ResourceDef;
  field: FieldDef;
  value: string;
  error?: string;
  fixed: boolean;
  onChange: (v: string) => void;
}) {
  const { def, field, value, error } = props;
  const id = `${def.path}-field-${field.name}`;
  const errorId = `${id}-error`;
  const refs = useRefOptions(field.kind === "ref" ? field.ref : undefined);

  if (props.fixed) {
    const labels = new Map((refs.data ?? []).map((o) => [o.id, o.label]));
    return (
      <Box>
        <Typography component="label" htmlFor={id} variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
          {field.label}
        </Typography>
        <Box id={id} data-testid={id} sx={{ mt: 0.5 }}>
          {formatValue(field, value, labels)}
        </Box>
      </Box>
    );
  }

  const common = {
    id,
    label: field.label,
    value,
    error: !!error,
    helperText: error ?? " ",
    fullWidth: true,
    onChange: (e: { target: { value: string } }) => props.onChange(e.target.value),
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const htmlInput: { [key: string]: any } = { "data-testid": id };
  if (error) htmlInput["aria-describedby"] = errorId;
  const formHelperText = { id: error ? errorId : `${id}-help` };

  if (field.kind === "ref") {
    return (
      <TextField
        {...common}
        select
        slotProps={{ select: { native: true }, htmlInput, inputLabel: { shrink: true }, formHelperText }}
      >
        <option value=""></option>
        {(refs.data ?? []).map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </TextField>
    );
  }
  if (field.kind === "longtext") {
    return (
      <TextField
        {...common}
        multiline
        rows={10}
        helperText={error ?? "Markdown is welcome: **bold**, *italic*, lists and links."}
        slotProps={{ htmlInput, formHelperText }}
      />
    );
  }
  return (
    <TextField
      {...common}
      type="text"
      slotProps={{ htmlInput: field.kind === "number" ? { ...htmlInput, inputMode: "decimal" } : htmlInput, formHelperText }}
    />
  );
}

function FormBody({ def, id, row }: { def: ResourceDef; id?: string; row?: Row }) {
  const editing = id !== undefined;
  const qc = useQueryClient();
  const { search } = useLocation();
  const draftStore = useNewDrafts();
  const [values, setValues] = useState<Values>(
    () => (!editing && draftStore.drafts[def.path]) || initialValues(def, row, search),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing ? api<Row>("PATCH", `/${def.path}/${id}`, payload) : api<Row>("POST", `/${def.path}`, payload),
    onSuccess: async (saved) => {
      if (!editing) draftStore.drop(def.path);
      qc.setQueryData([def.path, "detail", saved.id], saved);
      navigate(`/${def.path}/${saved.id}`);
      await qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "detail" && q.queryKey[2] === saved.id),
      });
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const change = (name: string, v: string) => {
    const next = { ...values, [name]: v };
    setValues(next);
    if (!editing) draftStore.save(def.path, next);
    if (errors[name]) {
      const rest = { ...errors };
      delete rest[name];
      setErrors(rest);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const result = buildPayload(def, values, editing);
    setErrors(result.errors);
    if (Object.keys(result.errors).length > 0 || result.formError) {
      if (result.formError) setFormError(result.formError);
      return;
    }
    save.mutate(result.payload);
  };

  return (
    <Surface>
      <Box component="form" noValidate onSubmit={submit}>
        {formError ? (
          <Alert severity="error" data-testid={`${def.path}-form-error`} sx={{ mb: 2 }}>
            {formError}
          </Alert>
        ) : null}
        <Stack spacing={1}>
          {formFields(def).map((f) => (
            <FieldControl
              key={f.name}
              def={def}
              field={f}
              value={values[f.name] ?? ""}
              error={errors[f.name]}
              fixed={editing && !!f.fixedOnEdit}
              onChange={(v) => change(f.name, v)}
            />
          ))}
        </Stack>
        <Stack direction="row" spacing={1} sx={{ mt: 2, justifyContent: "flex-end" }}>
          <Button
            type="button"
            onClick={() => navigate(editing ? `/${def.path}/${id}` : `/${def.path}`)}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" variant="contained" data-testid={`${def.path}-submit`} disabled={save.isPending}>
            {editing ? "Save" : "Create"}
          </Button>
        </Stack>
      </Box>
    </Surface>
  );
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const editing = id !== undefined;
  const existing = useQuery({
    queryKey: [def.path, "detail", id ?? ""],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: editing,
  });
  const title = editing ? `Edit ${def.singular}` : `New ${def.singular}`;

  if (editing && existing.isPending) return <Busy rows={5} />;
  if (editing && existing.isError) {
    return (
      <>
        <PageHeader title={title} />
        <Alert severity="error" data-testid={`${def.path}-alert`}>
          {errorMessage(existing.error)}
        </Alert>
      </>
    );
  }
  return (
    <Box sx={{ maxWidth: 760 }}>
      <PageHeader title={title} subtitle={def.intro} />
      <FormBody def={def} id={id} row={existing.data} />
    </Box>
  );
}
