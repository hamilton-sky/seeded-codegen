import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, messageOf } from "../lib/api";
import { useCatalog, useRow } from "../lib/data";
import { fieldLabel, type FieldDef, type ResourceDef, type ResourceKey, type Row } from "../lib/resources";
import { Link, navigate, useLocation } from "../lib/router";
import { Alert, Busy, Button, Card, FieldError, Input, PageTitle, Select } from "../ui/kit";

type Values = Record<string, string | boolean>;

export function FormPage({ res, id }: { res: ResourceDef; id?: string }) {
  const editing = id !== undefined;
  const row = useRow(res, id ?? "");
  const catalog = useCatalog();
  const { params } = useLocation();

  if (editing && row.isError) {
    return <Alert data-testid={`${res.path}-alert`}>{messageOf(row.error)}</Alert>;
  }
  if ((editing && row.isPending) || catalog.pending) {
    return <Busy />;
  }
  const initial = editing && row.data ? valuesFromRow(res, row.data) : valuesForNew(res, params);
  return (
    <FormBody
      key={id ?? "new"}
      res={res}
      id={id}
      initial={initial}
      nameOf={catalog.nameOf}
      options={catalog.rows}
    />
  );
}

function valuesFromRow(res: ResourceDef, row: Row): Values {
  const values: Values = {};
  for (const field of res.fields) {
    if (field.kind === "bool") {
      values[field.name] = row[field.name] === true;
    } else {
      const value = row[field.name];
      values[field.name] = value === undefined || value === null ? "" : String(value);
    }
  }
  return values;
}

function valuesForNew(res: ResourceDef, params: URLSearchParams): Values {
  const values: Values = {};
  for (const field of res.fields) {
    if (field.kind === "bool") {
      values[field.name] = false;
    } else {
      values[field.name] = params.get(field.name) ?? "";
    }
  }
  return values;
}

/** Checks the values like the server does. Returns the body to send, or the field errors. */
function buildBody(
  res: ResourceDef,
  values: Values,
  editing: boolean,
): { body: Record<string, unknown>; errors: Record<string, string> } {
  const body: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const field of res.fields) {
    if (field.serverSet || (editing && field.fixed)) {
      continue;
    }
    const raw = values[field.name];
    if (field.kind === "bool") {
      body[field.name] = raw === true;
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (text === "") {
      if (field.required) {
        errors[field.name] = "Required";
      }
      continue;
    }
    if (field.kind === "number") {
      const number = Number(text);
      if (!Number.isFinite(number)) {
        errors[field.name] = "Must be a number";
      } else if (number <= 0) {
        errors[field.name] = "Must be greater than 0";
      } else {
        body[field.name] = number;
      }
      continue;
    }
    body[field.name] = text;
  }
  return { body, errors };
}

function FormBody({
  res,
  id,
  initial,
  nameOf,
  options,
}: {
  res: ResourceDef;
  id: string | undefined;
  initial: Values;
  nameOf: (key: "trucks" | "shipments" | "packages", id: string) => string;
  options: Record<"trucks" | "shipments" | "packages", Row[]>;
}) {
  const editing = id !== undefined;
  const path = res.path;
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Values>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing ? api<Row>("PATCH", `/${path}/${id}`, body) : api<Row>("POST", `/${path}`, body),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries();
      navigate(`/ui/${path}/${saved.id}`);
    },
    onError: (error) => setFormError(messageOf(error)),
  });

  const set = (name: string, value: string | boolean) => setValues((prev) => ({ ...prev, [name]: value }));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const built = buildBody(res, values, editing);
    setErrors(built.errors);
    setFormError(null);
    if (Object.keys(built.errors).length > 0) {
      return;
    }
    save.mutate(built.body);
  };

  const controls = res.fields.filter((field) => !field.serverSet);

  return (
    <section>
      <PageTitle>{editing ? `Edit ${res.singular}` : `New ${res.singular}`}</PageTitle>
      <Card className="max-w-2xl p-4">
        <form onSubmit={submit} noValidate className="grid gap-3">
          {formError ? (
            <p data-testid={`${path}-form-error`} role="alert" className="rounded-md border border-danger/40 bg-danger-surface px-3 py-2 text-sm text-danger">
              {formError}
            </p>
          ) : null}
          {controls.map((field) => (
            <FieldControl
              key={field.name}
              res={res}
              field={field}
              editing={editing}
              value={values[field.name]}
              error={errors[field.name]}
              onChange={(value) => set(field.name, value)}
              nameOf={nameOf}
              options={options}
            />
          ))}
          <div className="mt-1 flex gap-2">
            <Button type="submit" data-testid={`${path}-submit`} disabled={save.isPending}>
              {editing ? "Save" : "Create"}
            </Button>
            <Link
              to={editing ? `/ui/${path}/${id}` : `/ui/${path}`}
              className="inline-flex h-8 items-center rounded-md px-3 text-sm text-muted hover:bg-surface-raised"
            >
              Cancel
            </Link>
          </div>
        </form>
      </Card>
    </section>
  );
}

function FieldControl({
  res,
  field,
  editing,
  value,
  error,
  onChange,
  nameOf,
  options,
}: {
  res: ResourceDef;
  field: FieldDef;
  editing: boolean;
  value: string | boolean | undefined;
  error: string | undefined;
  onChange: (value: string | boolean) => void;
  nameOf: (key: "trucks" | "shipments" | "packages", id: string) => string;
  options: Record<"trucks" | "shipments" | "packages", Row[]>;
}) {
  const controlId = `${res.path}-field-${field.name}`;
  const errorId = `${controlId}-error`;
  const label = fieldLabel(field);
  const text = typeof value === "string" ? value : "";

  if (editing && field.fixed) {
    return (
      <div>
        <span className="mb-1 block text-sm font-medium">{label}</span>
        <div id={controlId} data-testid={controlId} className="text-muted">
          {field.ref ? nameOf(field.ref, text) : text}
        </div>
      </div>
    );
  }

  if (field.kind === "bool") {
    return (
      <div>
        <label htmlFor={controlId} className="flex items-center gap-2 text-sm font-medium">
          <input
            id={controlId}
            data-testid={controlId}
            type="checkbox"
            checked={value === true}
            onChange={(event) => onChange(event.target.checked)}
            className="size-4 accent-[var(--accent)]"
          />
          {label}
        </label>
      </div>
    );
  }

  if (field.kind === "ref" && field.ref) {
    const refKey = field.ref;
    return (
      <div>
        <label htmlFor={controlId} className="mb-1 block text-sm font-medium">
          {label}
        </label>
        <Select
          id={controlId}
          data-testid={controlId}
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="" />
          {options[refKey].map((row) => (
            <option key={row.id} value={row.id}>
              {nameOf(refKey, row.id)}
            </option>
          ))}
        </Select>
        <FieldError id={errorId} message={error} />
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={controlId} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <Input
        id={controlId}
        data-testid={controlId}
        type="text"
        inputMode={field.kind === "number" ? "decimal" : undefined}
        placeholder={field.name === "priority" ? "standard or express" : undefined}
        value={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldError id={errorId} message={error} />
    </div>
  );
}
