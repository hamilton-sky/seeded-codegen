import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Checkbox, Form, PageHeader, SelectField, TextArea, TextField } from "panel-frame-ui";
import { api, errorMessage } from "./api.ts";
import { refPaths, useLookups } from "./data.ts";
import { Busy } from "./list.tsx";
import { Link, navigate, useLocation } from "./router.tsx";
import { fieldLabel, type FieldDef, type ResourceDef, type Row } from "./resources.ts";
import { formStore, type FormValues } from "./stores.ts";

function initialValues(def: ResourceDef, row: Row | null, prefill: URLSearchParams): FormValues {
  const values: FormValues = {};
  for (const f of def.fields.filter((x) => x.form)) {
    const v = row ? row[f.name] : prefill.get(f.name);
    if (f.kind === "boolean") values[f.name] = row ? Boolean(v) : v === "true";
    else values[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return values;
}

/** Turns the form's text into the JSON body, leaving bad numbers as typed for the schema to report. */
function toBody(fields: FieldDef[], values: FormValues, editing: boolean) {
  const body: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const raw = values[f.name];
    if (f.kind === "boolean") {
      body[f.name] = Boolean(raw);
      continue;
    }
    const text = String(raw ?? "").trim();
    if (text === "") {
      if (f.required) errors[f.name] = `${fieldLabel(f)} is required`;
      else if (editing) body[f.name] = null;
      continue;
    }
    if (f.kind === "number") body[f.name] = /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
    else body[f.name] = text;
  }
  return { body, errors };
}

function Control({
  def,
  field,
  value,
  error,
  options,
  onChange,
}: {
  def: ResourceDef;
  field: FieldDef;
  value: string | boolean;
  error?: string;
  options: { value: string; label: string }[];
  onChange: (v: string | boolean) => void;
}) {
  const id = `${def.path}-field-${field.name}`;
  const label = fieldLabel(field);
  const common = { id, "data-testid": id, label, error, name: field.name };
  switch (field.kind) {
    case "boolean":
      return <Checkbox {...common} checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />;
    case "longtext":
      return <TextArea {...common} value={String(value)} onChange={(e) => onChange(e.target.value)} />;
    case "enum":
    case "ref":
      return (
        <SelectField {...common} value={String(value)} onChange={(e) => onChange(e.target.value)}>
          <option value=""></option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </SelectField>
      );
    case "email":
      return <TextField {...common} type="email" value={String(value)} onChange={(e) => onChange(e.target.value)} />;
    default:
      return (
        <TextField
          {...common}
          type="text"
          inputMode={field.kind === "number" ? "decimal" : undefined}
          placeholder={field.name === "closesOn" ? "YYYY-MM-DD" : undefined}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const editing = id !== undefined;
  const qc = useQueryClient();
  const { search } = useLocation();
  const store = formStore(`${def.path}:${editing ? "edit" : "new"}`);
  const [mountKey] = useState(() => {
    // A fresh form each time the page opens.
    if (!editing) store.getState().reset(initialValues(def, null, search), "new");
    else store.getState().reset({}, null);
    return Math.random();
  });
  const values = store((s) => s.values);
  const errors = store((s) => s.errors);
  const formError = store((s) => s.formError);
  const loadedFor = store((s) => s.loadedFor);

  const detail = useQuery({
    queryKey: [def.path, "detail", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: editing,
  });
  useEffect(() => {
    if (editing && detail.data && loadedFor !== id) store.getState().reset(initialValues(def, detail.data, search), id);
  }, [editing, detail.data, loadedFor, id, def, store, search, mountKey]);

  const lookups = useLookups(refPaths(def));
  const formFields = def.fields.filter((f) => f.form);
  const editable = formFields.filter((f) => !(editing && f.fixed));

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing ? api<Row>("PATCH", `/${def.path}/${id}`, body) : api<Row>("POST", `/${def.path}`, body),
    onSuccess: (row) => {
      qc.setQueryData([def.path, "detail", row.id], row);
      void qc.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "detail" && q.queryKey[2] === row.id),
      });
      navigate(`/${def.path}/${row.id}`);
    },
    onError: (err) => store.getState().setErrors({}, errorMessage(err)),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const { body, errors: missing } = toBody(editable, values, editing);
    const fieldErrors: Record<string, string> = { ...missing };
    const schema = editing ? def.updateSchema : def.createSchema;
    const checked = schema.safeParse(body);
    let formProblem: string | null = null;
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        const name = String(issue.path[0] ?? "");
        if (editable.some((f) => f.name === name)) fieldErrors[name] ??= issue.message;
        else formProblem ??= issue.message;
      }
    }
    if (Object.keys(fieldErrors).length || formProblem) {
      store.getState().setErrors(fieldErrors, formProblem);
      return;
    }
    store.getState().setErrors({}, null);
    save.mutate(body);
  };

  if (editing && detail.isError) {
    return (
      <div className="app-stack">
        <PageHeader eyebrow={def.title} title={`${def.singular} not found`} />
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {errorMessage(detail.error)}
        </Alert>
      </div>
    );
  }
  if ((editing && loadedFor !== id) || !lookups.ready) return <Busy />;

  const optionsFor = (f: FieldDef) => {
    if (f.kind === "enum") return (f.options ?? []).map((o) => ({ value: o, label: o }));
    if (f.kind === "ref" && f.ref) {
      return lookups.rows(f.ref).map((r) => ({ value: r.id, label: lookups.name(f.ref!, r.id) }));
    }
    return [];
  };

  return (
    <div className="app-stack">
      <PageHeader
        eyebrow={<Link to={`/${def.path}`}>{def.title}</Link>}
        title={editing ? `Edit ${def.singular.toLowerCase()}` : `New ${def.singular.toLowerCase()}`}
      />
      <Card>
        <Form
          noValidate
          onSubmit={onSubmit}
          busy={save.isPending}
          error={formError ? <span data-testid={`${def.path}-form-error`}>{formError}</span> : undefined}
          actions={
            <>
              <Button type="submit" data-testid={`${def.path}-submit`} disabled={save.isPending}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button
                variant="quiet"
                onClick={() => navigate(editing ? `/${def.path}/${id}` : `/${def.path}`)}
              >
                Cancel
              </Button>
            </>
          }
        >
          {formFields.map((f) => {
            if (editing && f.fixed) {
              const v = String(values[f.name] ?? "");
              const fid = `${def.path}-field-${f.name}`;
              return (
                <div className="pf-field" key={f.name}>
                  <span className="pf-field-label">{fieldLabel(f)}</span>
                  <span id={fid} data-testid={fid} className="app-fixed">
                    {f.kind === "ref" && f.ref ? lookups.name(f.ref, v) : v}
                  </span>
                </div>
              );
            }
            return (
              <Control
                key={f.name}
                def={def}
                field={f}
                value={values[f.name] ?? (f.kind === "boolean" ? false : "")}
                error={errors[f.name]}
                options={optionsFor(f)}
                onChange={(v) => store.getState().setValue(f.name, v)}
              />
            );
          })}
        </Form>
      </Card>
    </div>
  );
}
