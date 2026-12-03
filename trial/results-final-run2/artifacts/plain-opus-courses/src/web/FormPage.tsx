import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { errorMessage, request, useAllRows } from "./api";
import { Loading } from "./ListPage";
import { navigate, useLocation } from "./router";
import { displayOf, labelFor, resources, type FieldDef, type ResourcePath, type Row } from "./resources";
import { formStore } from "./stores";

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function validate(field: FieldDef, raw: string): string | null {
  const value = raw.trim();
  const label = labelFor(field.name);
  if (!value) return `${label} is required`;
  if (field.kind === "email" && !EMAIL.test(value)) return `${label} must be an email address`;
  if (field.kind === "enum" && field.options && !field.options.includes(value)) {
    return `${label} must be one of ${field.options.join(", ")}`;
  }
  if (field.kind === "int") {
    if (!/^-?\d+$/.test(value)) return `${label} must be a whole number`;
    const n = Number(value);
    if (field.min !== undefined && n < field.min) {
      return field.max !== undefined
        ? `${label} must be between ${field.min} and ${field.max}`
        : `${label} must be at least ${field.min}`;
    }
    if (field.max !== undefined && n > field.max) {
      return field.min !== undefined
        ? `${label} must be between ${field.min} and ${field.max}`
        : `${label} must be at most ${field.max}`;
    }
  }
  return null;
}

function RefOptions({ path }: { path: ResourcePath }) {
  const rows = useAllRows(path);
  return (
    <>
      {(rows.data ?? []).map((row) => (
        <option key={row.id} value={row.id}>
          {displayOf(resources[path], row)}
        </option>
      ))}
    </>
  );
}

export function FormPage({ path, id }: { path: ResourcePath; id?: string }) {
  const def = resources[path];
  const editing = id !== undefined;
  const fields = def.fields.filter((f) => !f.computed);
  const queryClient = useQueryClient();
  const { search } = useLocation();
  const [formError, setFormError] = useState<string | null>(null);

  const useForm = formStore(path);
  const values = useForm((s) => s.values);
  const errors = useForm((s) => s.errors);
  const draftKey = useForm((s) => s.key);
  const start = useForm((s) => s.start);
  const setValue = useForm((s) => s.setValue);
  const setErrors = useForm((s) => s.setErrors);
  const clear = useForm((s) => s.clear);

  const existing = useQuery({
    queryKey: ["one", path, id],
    enabled: editing,
    queryFn: () => request<Row>("GET", `/${path}/${id}`),
  });

  const key = editing ? `edit:${id}` : "new";
  // A new form keeps a half-done draft; an edit form starts from the row as it is now.
  const startedFor = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (startedFor.current === key) return;
    setReady(false);
    if (editing) {
      if (existing.data && !existing.isFetching) {
        startedFor.current = key;
        const initial: Record<string, string> = {};
        for (const f of fields) initial[f.name] = String(existing.data[f.name] ?? "");
        start(key, initial);
        setReady(true);
      }
    } else {
      startedFor.current = key;
      const prefilled = fields.some((f) => search.get(f.name));
      if (useForm.getState().key !== "new" || prefilled) {
        const initial: Record<string, string> = {};
        for (const f of fields) initial[f.name] = search.get(f.name) ?? "";
        start("new", initial);
      }
      setReady(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, existing.data, existing.isFetching]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing ? request<Row>("PATCH", `/${path}/${id}`, body) : request<Row>("POST", `/${path}`, body),
    onSuccess: async (row) => {
      queryClient.setQueryData(["one", path, row.id], row);
      clear();
      await queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === "one" && q.queryKey[1] === path && q.queryKey[2] === row.id),
      });
      navigate(`/ui/${path}/${row.id}`);
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const found: Record<string, string> = {};
    const body: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = values[f.name] ?? "";
      const problem = validate(f, raw);
      if (problem) found[f.name] = problem;
      else body[f.name] = f.kind === "int" ? Number(raw.trim()) : raw.trim();
    }
    setErrors(found);
    if (Object.keys(found).length) return;
    save.mutate(body);
  }

  const title = editing ? `Edit ${def.singular.toLowerCase()}` : `New ${def.singular.toLowerCase()}`;

  if (editing && existing.isPending) return <Loading />;
  if (editing && existing.isError) {
    return (
      <div className="app-stack">
        <PageHeader title={title} />
        <Alert tone="error" data-testid={`${path}-alert`}>
          {errorMessage(existing.error)}
        </Alert>
      </div>
    );
  }
  if (draftKey !== key || !ready) return <Loading />;

  return (
    <div className="app-stack">
      <PageHeader title={title} />
      <Form
        noValidate
        onSubmit={submit}
        busy={save.isPending}
        error={formError ? <span data-testid={`${path}-form-error`}>{formError}</span> : undefined}
        actions={
          <>
            <Button type="submit" data-testid={`${path}-submit`} disabled={save.isPending}>
              {editing ? "Save" : "Create"}
            </Button>
            <Button
              variant="quiet"
              onClick={() => navigate(editing ? `/ui/${path}/${id}` : `/ui/${path}`)}
            >
              Cancel
            </Button>
          </>
        }
      >
        {fields.map((f) => {
          const common = {
            id: `${path}-field-${f.name}`,
            "data-testid": `${path}-field-${f.name}`,
            label: labelFor(f.name),
            name: f.name,
            error: errors[f.name],
            value: values[f.name] ?? "",
          };
          if (f.kind === "enum" || f.kind === "ref") {
            return (
              <SelectField key={f.name} {...common} onChange={(e) => setValue(f.name, e.target.value)}>
                <option value=""></option>
                {f.kind === "enum"
                  ? (f.options ?? []).map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))
                  : f.ref && <RefOptions path={f.ref} />}
              </SelectField>
            );
          }
          return (
            <TextField
              key={f.name}
              {...common}
              type={f.kind === "email" ? "email" : "text"}
              inputMode={f.kind === "int" ? "numeric" : undefined}
              onChange={(e) => setValue(f.name, e.target.value)}
            />
          );
        })}
      </Form>
    </div>
  );
}
