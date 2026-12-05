import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { Alert, Box, Button, Paper, Skeleton, Stack, Typography } from "@mui/material";
import { api, queryClient } from "./api.ts";
import { navigate, navProps } from "./router.tsx";
import { SelectControl, TextControl } from "./controls.tsx";
import { refPaths, type FieldDef, type ResourceDef } from "./resources.ts";
import { useRefNames, type Row } from "./data.ts";

interface FormState {
  values: Record<string, string>;
  errors: Record<string, string>;
  formError: string;
}

function valuesFromRow(def: ResourceDef, row: Row): Record<string, string> {
  const values: Record<string, string> = {};
  for (const f of def.fields) {
    const value = row[f.name];
    values[f.name] = value === null || value === undefined ? "" : String(value);
  }
  return values;
}

/** Turns the typed text into the body the schemas expect: numbers as numbers, empty optional values left out. */
function bodyFromValues(def: ResourceDef, values: Record<string, string>, mode: "new" | "edit"): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (f.form === "none") continue;
    if (mode === "edit" && f.form === "fixed") continue;
    const raw = values[f.name] ?? "";
    if (f.kind === "number") {
      const trimmed = raw.trim();
      if (trimmed === "") continue;
      // Text that is not a plain number is kept as text, so the schema reports it.
      body[f.name] = /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : raw;
      continue;
    }
    if (raw === "" && !f.required) {
      // An optional text cleared on edit is sent as empty, so the server clears it.
      if (mode === "edit") body[f.name] = "";
      continue;
    }
    body[f.name] = raw;
  }
  return body;
}

function initialValues(def: ResourceDef, params: URLSearchParams): Record<string, string> {
  const values: Record<string, string> = {};
  for (const f of def.fields) values[f.name] = params.get(f.name) ?? "";
  return values;
}

/** The create and edit form of one resource. */
export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const p = def.path;
  const mode: "new" | "edit" = id ? "edit" : "new";
  const params = new URLSearchParams(window.location.search);
  const [form] = useState(() =>
    createStore<FormState>()(() => ({ values: initialValues(def, params), errors: {}, formError: "" })),
  );
  const { values, errors, formError } = useStore(form);
  const names = useRefNames(refPaths(def));

  const existing = useQuery({
    queryKey: [p, "one", id],
    queryFn: () => api<Row>("GET", `${p}/${id}`),
    enabled: Boolean(id),
  });

  useEffect(() => {
    if (existing.data) form.setState({ values: valuesFromRow(def, existing.data) });
  }, [existing.data, def, form]);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      mode === "new" ? api<Row>("POST", p, body) : api<Row>("PATCH", `${p}/${id}`, body),
    onSuccess: (row) => {
      queryClient.invalidateQueries();
      queryClient.setQueryData([p, "one", row.id], row);
      navigate(`/ui/${p}/${row.id}`);
    },
    onError: (error) => form.setState({ formError: error.message }),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = bodyFromValues(def, form.getState().values, mode);
    const schema = mode === "new" ? def.schemas.create : def.schemas.update;
    const result = schema.safeParse(body);
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      form.setState({ errors: fieldErrors, formError: "" });
      return;
    }
    form.setState({ errors: {}, formError: "" });
    save.mutate(result.data);
  };

  const setValue = (name: string, value: string) => {
    form.setState((state) => ({ values: { ...state.values, [name]: value } }));
  };

  const optionsFor = (f: FieldDef) =>
    Array.from(names[f.ref ?? ""]?.entries() ?? []).map(([value, label]) => ({ value, label }));

  const renderField = (f: FieldDef) => {
    const fieldId = `${p}-field-${f.name}`;
    const error = errors[f.name];
    if (f.form === "fixed" && mode === "edit") {
      const shown = f.kind === "reference" ? (names[f.ref ?? ""]?.get(values[f.name]) ?? values[f.name]) : values[f.name];
      return (
        <Box key={f.name}>
          <Typography component="label" htmlFor={fieldId} variant="body2" sx={{ display: "block", color: "text.secondary", mb: 0.5 }}>
            {f.label}
          </Typography>
          <Typography id={fieldId} data-testid={fieldId}>
            {shown}
          </Typography>
        </Box>
      );
    }
    if (f.kind === "reference") {
      return (
        <SelectControl
          key={f.name}
          id={fieldId}
          label={f.label}
          value={values[f.name] ?? ""}
          onChange={(v) => setValue(f.name, v)}
          options={optionsFor(f)}
          error={error}
        />
      );
    }
    return (
      <TextControl
        key={f.name}
        id={fieldId}
        label={f.label}
        value={values[f.name] ?? ""}
        onChange={(v) => setValue(f.name, v)}
        error={error}
        type={f.kind === "email" ? "email" : "text"}
        multiline={f.kind === "textarea"}
      />
    );
  };

  if (mode === "edit" && existing.isPending) {
    return (
      <Paper aria-busy="true" sx={{ p: 2 }}>
        <Skeleton />
        <Skeleton />
        <Skeleton />
      </Paper>
    );
  }
  if (mode === "edit" && existing.isError) {
    return (
      <Alert severity="error" data-testid={`${p}-alert`}>
        {existing.error.message}
      </Alert>
    );
  }

  const back = mode === "new" ? `/ui/${p}` : `/ui/${p}/${id}`;
  const title = mode === "new" ? `New ${def.singular.toLowerCase()}` : `Edit ${def.singular.toLowerCase()}`;

  return (
    <Stack gap={2}>
      <Typography variant="h4" component="h1">
        {title}
      </Typography>
      <Paper sx={{ p: 3 }}>
        <Box component="form" noValidate onSubmit={submit}>
          <Stack gap={2.5}>
            {def.fields.filter((f) => f.form !== "none").map(renderField)}
            {formError && (
              <Alert severity="error" data-testid={`${p}-form-error`}>
                {formError}
              </Alert>
            )}
            <Stack direction="row" gap={1}>
              <Button type="submit" variant="contained" data-testid={`${p}-submit`} disabled={save.isPending}>
                {mode === "new" ? "Create" : "Save"}
              </Button>
              <Button variant="text" {...navProps(back)}>
                Cancel
              </Button>
            </Stack>
          </Stack>
        </Box>
      </Paper>
    </Stack>
  );
}
