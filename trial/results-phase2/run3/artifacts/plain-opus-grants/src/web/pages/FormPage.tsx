import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { z } from "zod";
import { zodFieldErrors } from "../../shared/errors.ts";
import { api, errorText, useAllRows } from "../api.ts";
import { displayOf, formatValue, humanize, labelOf, resourceByPath, type FieldDef, type ResourceDef } from "../resources.ts";
import { linkProps, navigate, useSearchParams } from "../router.tsx";
import { Busy, ErrorAlert, Field, PageHeader, Reveal, useRefNames } from "../ui.tsx";

type Row = Record<string, unknown>;
type Values = Record<string, string>;

interface DraftState {
  drafts: Record<string, Values>;
  setField: (key: string, field: string, value: string) => void;
  init: (key: string, values: Values) => void;
  clear: (key: string) => void;
}

/** Form drafts, so a form left half done is still there on return. */
const useDrafts = create<DraftState>((set) => ({
  drafts: {},
  setField: (key, field, value) => set((s) => ({ drafts: { ...s.drafts, [key]: { ...s.drafts[key], [field]: value } } })),
  init: (key, values) => set((s) => ({ drafts: { ...s.drafts, [key]: values } })),
  clear: (key) =>
    set((s) => {
      const next = { ...s.drafts };
      delete next[key];
      return { drafts: next };
    }),
}));

const NUMBER = /^-?\d+(\.\d+)?$/;

function RefSelect({ field, id, value, onChange, error }: { field: FieldDef; id: string; value: string; onChange: (v: string) => void; error?: string }) {
  const rows = useAllRows(field.ref!);
  const def = resourceByPath[field.ref!];
  const options = (rows.data ?? []).map((r) => ({ value: String(r.id), label: displayOf(def, r) }));
  if (value && !options.some((o) => o.value === value)) options.push({ value, label: value });
  return <Field id={id} label={labelOf(field)} value={value} onChange={onChange} error={error} options={options} />;
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const editing = id !== undefined;
  const key = `${def.path}:${id ?? "new"}`;
  const qc = useQueryClient();
  const params = useSearchParams();
  const values = useDrafts((s) => s.drafts[key]) ?? {};
  const { setField, init, clear } = useDrafts();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const refs = useRefNames(def.fields);
  const fields = def.fields.filter((f) => f.form);

  const existing = useQuery({
    queryKey: [def.path, "one", id],
    enabled: editing,
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
  });

  useEffect(() => {
    if (editing && existing.data) {
      const v: Values = {};
      for (const f of fields) v[f.name] = existing.data[f.name] == null ? "" : String(existing.data[f.name]);
      init(key, v);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, existing.data, key]);

  useEffect(() => {
    if (!editing) {
      // Prefill references passed in the URL, e.g. /reviews/new?proposalId=...
      for (const f of fields) {
        const p = params.get(f.name);
        if (p && !values[f.name]) setField(key, f.name, p);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const save = useMutation({
    mutationFn: (payload: Row) =>
      editing ? api<Row>("PATCH", `/${def.path}/${id}`, payload) : api<Row>("POST", `/${def.path}`, payload),
    onSuccess: (row) => {
      qc.setQueryData([def.path, "one", String(row.id)], row);
      qc.invalidateQueries({ predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "one" && q.queryKey[2] === row.id) });
      clear(key);
      navigate(`/${def.path}/${row.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};
    const payload: Row = {};
    for (const f of fields) {
      if (editing && f.fixed) continue;
      const raw = values[f.name] ?? "";
      const label = labelOf(f);
      if (f.kind === "number" || f.kind === "int") {
        const t = raw.trim();
        if (!t) {
          if (f.required) errs[f.name] = `${label} is required`;
          else payload[f.name] = editing ? null : undefined;
        } else if (!NUMBER.test(t)) errs[f.name] = `${label} must be a number`;
        else payload[f.name] = Number(t);
      } else if (f.kind === "longtext") {
        payload[f.name] = raw;
      } else if (!raw.trim()) {
        if (f.required) payload[f.name] = f.ref ? undefined : raw;
        else if (editing) payload[f.name] = null;
      } else payload[f.name] = raw;
    }
    const schema = (editing ? def.update : def.create) as z.ZodType;
    const result = schema.safeParse(payload);
    if (!result.success) for (const [k, m] of Object.entries(zodFieldErrors(result.error))) errs[k] ??= m;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    save.mutate(payload);
  };

  if (editing && existing.isPending) return <Busy rows={5} />;
  if (editing && existing.isError)
    return <ErrorAlert testid={`${def.path}-alert`} message={errorText(existing.error)} />;

  const title = editing ? `Edit ${def.singular}` : `New ${def.singular}`;
  return (
    <Reveal>
      <PageHeader title={humanize(title)} intro={def.intro} />
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, maxWidth: 760 }}>
        <Box component="form" noValidate onSubmit={submit}>
          <Stack spacing={2.5}>
            {formError && (
              <Alert severity="error" data-testid={`${def.path}-form-error`} role="alert">
                {formError}
              </Alert>
            )}
            {fields.map((f) => {
              const fid = `${def.path}-field-${f.name}`;
              const onChange = (v: string) => setField(key, f.name, v);
              if (editing && f.fixed)
                return (
                  <Box key={f.name}>
                    <Typography variant="body2" color="text.secondary" component="label" htmlFor={fid}>
                      {labelOf(f)}
                    </Typography>
                    <Typography id={fid} data-testid={fid}>
                      {formatValue(f, existing.data?.[f.name], f.ref ? refs[f.ref] : undefined)}
                    </Typography>
                  </Box>
                );
              if (f.ref)
                return <RefSelect key={f.name} field={f} id={fid} value={values[f.name] ?? ""} onChange={onChange} error={errors[f.name]} />;
              return (
                <Field
                  key={f.name}
                  id={fid}
                  label={labelOf(f)}
                  value={values[f.name] ?? ""}
                  onChange={onChange}
                  error={errors[f.name]}
                  multiline={f.kind === "longtext"}
                />
              );
            })}
            {def.path === "proposals" && (
              <Typography variant="body2" color="text.secondary">
                The summary is written in Markdown. The amount is in euros, from 1,000 to 250,000.
              </Typography>
            )}
            <Stack direction="row" spacing={1}>
              <Button type="submit" variant="contained" data-testid={`${def.path}-submit`} disabled={save.isPending}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button {...linkProps(editing ? `/${def.path}/${id}` : `/${def.path}`)}>Cancel</Button>
            </Stack>
          </Stack>
        </Box>
      </Paper>
    </Reveal>
  );
}
