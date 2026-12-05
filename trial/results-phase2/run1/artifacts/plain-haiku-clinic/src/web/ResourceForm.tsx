import { useState, type FormEvent, type ReactNode } from "react";
import { Link as RouterLink, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ZodError } from "zod";
import { Alert, Button, Paper, Skeleton, Stack, Typography } from "@mui/material";
import { api, messageOf, type Row } from "./api.ts";
import { FieldLabel, SelectInput, TextArea, TextInput } from "./controls.tsx";
import { labelOf, toLisbonInput } from "./format.ts";
import { useRefOptions, type Option } from "./hooks.ts";
import type { FieldDef, ResourceConfig } from "./resources.ts";

type Values = Record<string, string>;

function valuesFromRow(config: ResourceConfig, row: Row): Values {
  const out: Values = {};
  for (const f of config.fields) {
    const v = row[f.name];
    if (f.kind === "datetime" && typeof v === "string") out[f.name] = toLisbonInput(v);
    else out[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return out;
}

function blankValues(config: ResourceConfig): Values {
  return Object.fromEntries(config.fields.map((f) => [f.name, ""]));
}

/** The request body from the typed values: numbers as numbers, blank optional text as null. */
function bodyFromValues(config: ResourceConfig, values: Values): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of config.fields) {
    const raw = (values[f.name] ?? "").trim();
    if (f.kind === "number") body[f.name] = raw === "" ? Number.NaN : Number(raw);
    else if (raw === "" && f.optional) body[f.name] = null;
    else body[f.name] = raw;
  }
  return body;
}

function fieldErrorsFrom(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "");
    if (key && !out[key]) out[key] = issue.message;
  }
  return out;
}

export function ResourceForm({ config, mode }: { config: ResourceConfig; mode: "create" | "edit" }) {
  const { id = "" } = useParams();
  const row = useQuery({
    queryKey: ["row", config.path, id],
    queryFn: () => api<Row>(`/${config.path}/${id}`),
    enabled: mode === "edit",
  });

  if (mode === "edit") {
    if (row.isPending) {
      return (
        <Stack aria-busy="true">
          <Skeleton variant="rounded" height={260} />
        </Stack>
      );
    }
    if (row.isError) {
      return (
        <Alert severity="error" data-testid={`${config.path}-alert`}>
          {messageOf(row.error)}
        </Alert>
      );
    }
  }
  return <FormBody key={row.data?.id ?? "new"} config={config} mode={mode} id={id} initial={row.data ?? null} />;
}

function FormBody({
  config,
  mode,
  id,
  initial,
}: {
  config: ResourceConfig;
  mode: "create" | "edit";
  id: string;
  initial: Row | null;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const refOptions = useRefOptions(config.refs);
  const [values, setValues] = useState<Values>(() => (initial ? valuesFromRow(config, initial) : blankValues(config)));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: unknown) =>
      mode === "create"
        ? api<Row>(`/${config.path}`, { method: "POST", body })
        : api<Row>(`/${config.path}/${id}`, { method: "PATCH", body }),
    onSuccess: async (saved) => {
      queryClient.setQueryData(["row", config.path, saved.id], saved);
      await queryClient.invalidateQueries({ queryKey: ["list", config.path] });
      navigate(`/${config.path}/${saved.id}`);
    },
    onError: (error) => setFormError(messageOf(error)),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const parsed = config.schema.safeParse(bodyFromValues(config, values));
    if (!parsed.success) {
      setFieldErrors(fieldErrorsFrom(parsed.error));
      return;
    }
    setFieldErrors({});
    save.mutate(parsed.data);
  }

  const cancelTo = mode === "edit" ? `/${config.path}/${id}` : `/${config.path}`;

  return (
    <Paper component="form" noValidate onSubmit={submit} sx={{ p: 3, maxWidth: 720 }}>
      <Stack spacing={2.5}>
        <Typography variant="h4" component="h1">
          {mode === "create" ? `New ${config.singular}` : `Edit ${config.singular}`}
        </Typography>

        {formError && (
          <Alert severity="error" data-testid={`${config.path}-form-error`}>
            {formError}
          </Alert>
        )}

        {config.fields.map((field) => (
          <FieldBox
            key={field.name}
            config={config}
            field={field}
            value={values[field.name] ?? ""}
            error={fieldErrors[field.name]}
            options={refOptions[field.name] ?? []}
            onChange={(value) => setValues((v) => ({ ...v, [field.name]: value }))}
          />
        ))}

        <Stack direction="row" spacing={1}>
          <Button type="submit" variant="contained" data-testid={`${config.path}-submit`} disabled={save.isPending}>
            {mode === "create" ? "Create" : "Save"}
          </Button>
          <Button component={RouterLink} to={cancelTo}>
            Cancel
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
}

function FieldBox({
  config,
  field,
  value,
  error,
  options,
  onChange,
}: {
  config: ResourceConfig;
  field: FieldDef;
  value: string;
  error: string | undefined;
  options: Option[];
  onChange: (value: string) => void;
}) {
  const id = `${config.path}-field-${field.name}`;
  const errorId = `${id}-error`;
  const invalid = Boolean(error);
  const common = {
    id,
    name: field.name,
    "data-testid": id,
    "aria-invalid": invalid ? true : undefined,
    "aria-describedby": invalid ? errorId : undefined,
    value,
  };

  let control: ReactNode;
  if (field.kind === "longtext") {
    control = <TextArea {...common} onChange={(e) => onChange(e.target.value)} />;
  } else if (field.kind === "select" || field.kind === "ref") {
    const choices: Option[] = field.kind === "ref" ? options : (field.options ?? []).map((o) => ({ id: o, label: o }));
    control = (
      <SelectInput {...common} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {choices.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </SelectInput>
    );
  } else {
    control = (
      <TextInput
        {...common}
        type={field.kind === "email" ? "email" : "text"}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  return (
    <div>
      <FieldLabel htmlFor={id}>{labelOf(config.refs, field.name)}</FieldLabel>
      {control}
      {invalid && (
        <Typography id={errorId} color="error" variant="body2" sx={{ mt: 0.5 }}>
          {error}
        </Typography>
      )}
    </div>
  );
}
