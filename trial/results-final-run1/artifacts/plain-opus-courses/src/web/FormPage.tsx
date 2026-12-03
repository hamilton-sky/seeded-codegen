import { useEffect, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { Alert, Button, Card, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { api, errorMessage, queryClient, type Row } from "./api";
import { Busy } from "./components";
import { useAll, useRow } from "./queries";
import {
  displayOf,
  labelOf,
  resources,
  type FieldDef,
  type ResourceDef,
  type ResourcePath,
} from "./resources";
import { navigate } from "./router";

type FormState = {
  /** Which form the values belong to: `new` or a row id. */
  owner: string | null;
  values: Record<string, string>;
  errors: Record<string, string>;
  formError: string | null;
  start: (owner: string, values: Record<string, string>) => void;
  setValue: (name: string, value: string) => void;
  setErrors: (errors: Record<string, string>) => void;
  setFormError: (message: string | null) => void;
};

function formStore(): UseBoundStore<StoreApi<FormState>> {
  return create<FormState>()((set) => ({
    owner: null,
    values: {},
    errors: {},
    formError: null,
    start: (owner, values) => set({ owner, values, errors: {}, formError: null }),
    setValue: (name, value) =>
      set((s) => {
        const errors = { ...s.errors };
        delete errors[name];
        return { values: { ...s.values, [name]: value }, errors };
      }),
    setErrors: (errors) => set({ errors }),
    setFormError: (formError) => set({ formError }),
  }));
}

// One small store per form: the half-done values and their errors.
const formStores: Record<ResourcePath, UseBoundStore<StoreApi<FormState>>> = {
  courses: formStore(),
  students: formStore(),
  enrolments: formStore(),
};

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function check(field: FieldDef, raw: string): string | null {
  const value = raw.trim();
  const label = labelOf(field.name);
  if (!value) return `${label} is required`;
  switch (field.kind) {
    case "email":
      return EMAIL.test(value) ? null : `${label} must be an email address`;
    case "int": {
      if (!/^-?\d+$/.test(value)) return `${label} must be a whole number`;
      const n = Number(value);
      if (field.min !== undefined && n < field.min) return `${label} must be at least ${field.min}`;
      if (field.max !== undefined && n > field.max) return `${label} must be at most ${field.max}`;
      return null;
    }
    case "choice":
      return field.choices?.includes(value)
        ? null
        : `${label} must be one of ${field.choices?.join(", ")}`;
    default:
      return null;
  }
}

function toBody(fields: FieldDef[], values: Record<string, string>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  for (const f of fields) {
    const value = (values[f.name] ?? "").trim();
    body[f.name] = f.kind === "int" ? Number(value) : value;
  }
  return body;
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const editing = id !== undefined;
  const row = useRow(def.path, id ?? "", editing);
  const store = formStores[def.path];
  const { owner, values, errors, formError, start, setValue, setErrors, setFormError } = store();
  const fields = def.fields.filter((f) => f.input);
  const formOwner = editing ? id : "new";
  const rowData = editing ? row.data : undefined;

  useEffect(() => {
    // Start a fresh form whenever the page opens.
    if (!editing) start("new", Object.fromEntries(fields.map((f) => [f.name, ""])));
    else start("loading", {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.path, editing, id]);

  useEffect(() => {
    if (editing && rowData && owner === "loading") {
      start(
        `edit:${formOwner}:${rowData.id}`,
        Object.fromEntries(
          fields.map((f) => [f.name, rowData[f.name] == null ? "" : String(rowData[f.name])]),
        ),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, rowData, owner]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api<Row>("PATCH", `/${def.path}/${encodeURIComponent(id)}`, body)
        : api<Row>("POST", `/${def.path}`, body),
    onSuccess: (saved) => {
      queryClient.setQueryData([def.path, "one", saved.id], saved);
      void queryClient.invalidateQueries({
        predicate: (q) =>
          !(q.queryKey[0] === def.path && q.queryKey[1] === "one" && q.queryKey[2] === saved.id),
      });
      start("done", {});
      navigate(`/${def.path}/${saved.id}`);
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const ready = editing ? owner === `edit:${formOwner}:${rowData?.id}` : owner === "new";

  if (editing && row.isError) {
    return (
      <div className="app-page">
        <PageHeader title={`Edit ${def.singular}`} />
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {errorMessage(row.error)}
        </Alert>
      </div>
    );
  }
  if ((editing && row.isPending) || !ready) return <Busy label="Loading form" />;

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (save.isPending) return;
    const found: Record<string, string> = {};
    for (const f of fields) {
      const problem = check(f, values[f.name] ?? "");
      if (problem) found[f.name] = problem;
    }
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) return;
    save.mutate(toBody(fields, values));
  };

  const title = editing
    ? `Edit ${rowData ? (def.display ? displayOf(def, rowData) : def.singular) : def.singular}`
    : `New ${def.singular}`;

  return (
    <div className="app-page">
      <PageHeader title={title} />
      <Card>
        <Form
          noValidate
          onSubmit={onSubmit}
          busy={save.isPending}
          error={
            formError ? <span data-testid={`${def.path}-form-error`}>{formError}</span> : undefined
          }
          actions={
            <div className="app-actions">
              <Button type="submit" data-testid={`${def.path}-submit`} disabled={save.isPending}>
                {editing ? "Save" : "Create"}
              </Button>
              <Button
                type="button"
                variant="quiet"
                onClick={() => navigate(editing ? `/${def.path}/${id}` : `/${def.path}`)}
              >
                Cancel
              </Button>
            </div>
          }
        >
          {fields.map((f) => (
            <FieldControl
              key={f.name}
              path={def.path}
              field={f}
              value={values[f.name] ?? ""}
              error={errors[f.name]}
              onChange={(v) => setValue(f.name, v)}
            />
          ))}
        </Form>
      </Card>
    </div>
  );
}

function FieldControl({
  path,
  field,
  value,
  error,
  onChange,
}: {
  path: ResourcePath;
  field: FieldDef;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const id = `${path}-field-${field.name}`;
  const label = labelOf(field.name);
  if (field.kind === "ref" && field.ref) {
    return <RefSelect id={id} label={label} target={field.ref} value={value} error={error} onChange={onChange} />;
  }
  const listId = field.kind === "choice" ? `${id}-choices` : undefined;
  return (
    <>
      <TextField
        id={id}
        data-testid={id}
        label={label}
        name={field.name}
        type={field.kind === "email" ? "email" : "text"}
        inputMode={field.kind === "int" ? "numeric" : undefined}
        list={listId}
        autoComplete="off"
        hint={field.kind === "choice" ? `One of: ${field.choices?.join(", ")}` : undefined}
        value={value}
        error={error}
        onChange={(e) => onChange(e.target.value)}
      />
      {listId ? (
        <datalist id={listId}>
          {field.choices?.map((c) => <option key={c} value={c} />)}
        </datalist>
      ) : null}
    </>
  );
}

function RefSelect({
  id,
  label,
  target,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  target: ResourcePath;
  value: string;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const rows = useAll(target);
  return (
    <SelectField
      id={id}
      data-testid={id}
      label={label}
      name={id}
      value={value}
      error={error}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value=""></option>
      {(rows.data ?? []).map((r) => (
        <option key={r.id} value={r.id}>
          {displayOf(resources[target], r)}
        </option>
      ))}
    </SelectField>
  );
}
