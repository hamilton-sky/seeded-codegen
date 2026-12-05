import { Alert, Box, Button, FormHelperText, Stack, TextField, Typography } from "@mui/material";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "./api";
import type { Field, Resource } from "./config";
import { ErrorAlert, Loading, Row, useRefLists } from "./lib";

const LIST_KINDS = ["enumMany", "refMany"];
type Values = Record<string, any>;

function toValues(res: Resource, row?: Row): Values {
  const values: Values = {};
  for (const f of res.fields) {
    if (f.kind === "readonly") continue;
    const v = row?.[f.name];
    if (LIST_KINDS.includes(f.kind)) values[f.name] = Array.isArray(v) ? v : [];
    else values[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return values;
}

/** The body the API takes. Empty optional text is sent as null; numbers are sent as numbers when they are whole. */
function toPayload(res: Resource, values: Values): Values {
  const out: Values = {};
  for (const f of res.fields) {
    if (f.kind === "readonly") continue;
    const v = values[f.name];
    if (LIST_KINDS.includes(f.kind)) out[f.name] = v;
    else if (f.kind === "number") out[f.name] = v === "" ? null : /^\d+$/.test(v.trim()) ? Number(v) : v;
    else out[f.name] = v === "" ? null : v;
  }
  return out;
}

export function FormPage({ res, mode }: { res: Resource; mode: "create" | "edit" }) {
  const { id = "" } = useParams();
  const existing = useQuery({
    queryKey: [res.path, id],
    queryFn: () => api<Row>("GET", `/${res.path}/${id}`),
    enabled: mode === "edit",
  });

  if (mode === "edit" && existing.isPending) return <Loading />;
  if (mode === "edit" && existing.error) return <ErrorAlert testid={`${res.path}-alert`} error={existing.error} />;
  return <FormBody key={existing.data?.id ?? "new"} res={res} mode={mode} row={existing.data} id={id} />;
}

function FormBody({ res, mode, row, id }: { res: Resource; mode: "create" | "edit"; row?: Row; id: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const lists = useRefLists();
  const [values, setValues] = useState<Values>(() => toValues(res, row));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (payload: Values) =>
      mode === "create"
        ? api<Row>("POST", `/${res.path}`, payload)
        : api<Row>("PATCH", `/${res.path}/${id}`, payload),
    onSuccess: async (saved) => {
      qc.setQueryData([res.path, saved.id], saved);
      await qc.invalidateQueries();
      navigate(`/${res.path}/${saved.id}`);
    },
    onError: (e: Error) => setFormError(e.message),
  });

  const set = (name: string, v: unknown) => setValues((s) => ({ ...s, [name]: v }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload = toPayload(res, values);
    const parsed = res.schema.safeParse(payload);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errs[key]) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    save.mutate(payload);
  };

  const optionsFor = (f: Field): { value: string; label: string }[] => {
    if (f.kind === "ref" || f.kind === "refMany") {
      return f.ref === "speakers"
        ? lists.speakers.map((s) => ({ value: s.id, label: s.fullName }))
        : lists.rooms.map((r) => ({ value: r.id, label: r.name }));
    }
    return (f.options ?? []).map((o) => ({ value: o, label: o }));
  };

  const renderField = (f: Field) => {
    const controlId = `${res.path}-field-${f.name}`;
    const testid = controlId;
    const error = fieldErrors[f.name];

    if (f.kind === "readonly") {
      if (mode === "create") return null;
      return (
        <Box key={f.name} sx={{ mb: 2 }}>
          <Typography variant="body2" color="text.secondary">
            {f.label}
          </Typography>
          <Typography id={controlId} data-testid={testid}>
            {row?.[f.name] ?? ""}
          </Typography>
        </Box>
      );
    }

    const isSelect = f.kind === "enum" || f.kind === "enumMany" || f.kind === "ref" || f.kind === "refMany";
    const multiple = f.kind === "enumMany" || f.kind === "refMany";
    return (
      <Box key={f.name}>
        <TextField
          id={controlId}
          label={f.label}
          fullWidth
          margin="normal"
          type={f.kind === "email" ? "email" : "text"}
          error={!!error}
          value={values[f.name] ?? (multiple ? [] : "")}
          onChange={(e) => {
            if (multiple) {
              set(f.name, Array.from((e.target as unknown as HTMLSelectElement).selectedOptions, (o) => o.value));
            } else {
              set(f.name, e.target.value);
            }
          }}
          select={isSelect}
          SelectProps={isSelect ? { native: true, multiple } : undefined}
          inputProps={{ "data-testid": testid }}
        >
          {isSelect && !multiple && <option value="" />}
          {isSelect && optionsFor(f).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </TextField>
        {error && (
          <FormHelperText id={`${controlId}-error`} error sx={{ mt: -1 }}>
            {error}
          </FormHelperText>
        )}
      </Box>
    );
  };

  return (
    <Box component="form" noValidate onSubmit={submit} sx={{ maxWidth: 720 }}>
      <Typography variant="h4" component="h1" sx={{ mb: 1 }}>
        {mode === "create" ? `New ${res.title.toLowerCase().replace(/s$/, "")}` : `Edit ${res.title.toLowerCase().replace(/s$/, "")}`}
      </Typography>
      {formError && (
        <Alert severity="error" data-testid={`${res.path}-form-error`} sx={{ mb: 2 }}>
          {formError}
        </Alert>
      )}
      {res.fields.map(renderField)}
      <Stack direction="row" gap={1} sx={{ mt: 2 }}>
        <Button type="submit" variant="contained" data-testid={`${res.path}-submit`} disabled={save.isPending}>
          {mode === "create" ? "Create" : "Save"}
        </Button>
        <Button component={Link} to={mode === "create" ? `/${res.path}` : `/${res.path}/${id}`}>
          Back
        </Button>
      </Stack>
    </Box>
  );
}
