import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { messageOf, request, type Row } from "../lib/api";
import { navigate } from "../lib/router";
import { useRefData, type RefData } from "../lib/data";
import { Alert, Button, Checkbox, Input, Select, Skeleton } from "../components/ui";
import { fieldLabel, formatValue, type FieldDef, type Resource } from "../resources";

type Values = Record<string, string>;

const NUMBER_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

function initialValues(resource: Resource, row: Row | null): Values {
  const values: Values = {};
  for (const field of resource.fields) {
    if (field.readonly) continue;
    const raw = row ? row[field.name] : undefined;
    if (field.kind === "boolean") {
      values[field.name] = raw === true ? "true" : "false";
    } else {
      values[field.name] = raw === undefined || raw === null ? "" : String(raw);
    }
  }
  return values;
}

/** Checks the values first. Nothing is sent when a check fails. */
function buildBody(resource: Resource, editing: boolean, values: Values): { body: Row; errors: Record<string, string> } {
  const body: Row = {};
  const errors: Record<string, string> = {};
  for (const field of resource.fields) {
    if (field.readonly) continue;
    if (editing && field.immutable) continue;
    const raw = (values[field.name] ?? "").trim();
    if (field.kind === "boolean") {
      body[field.name] = raw === "true";
    } else if (field.kind === "number") {
      if (raw === "") {
        if (field.required) errors[field.name] = "Required";
      } else if (!NUMBER_PATTERN.test(raw)) {
        errors[field.name] = "Must be a number";
      } else if (field.positive && Number(raw) <= 0) {
        errors[field.name] = "Must be greater than zero";
      } else {
        body[field.name] = Number(raw);
      }
    } else if (raw === "") {
      if (field.required) errors[field.name] = "Required";
      else body[field.name] = null;
    } else {
      body[field.name] = raw;
    }
  }
  return { body, errors };
}

export function FormPage({ resource, id }: { resource: Resource; id: string | null }) {
  const detail = useQuery({
    queryKey: [resource.path, "detail", id],
    queryFn: () => request<Row>("GET", `/${resource.path}/${id ?? ""}`),
    enabled: id !== null,
  });
  const refs = useRefData(resource);

  if (id === null) {
    return <FormBody resource={resource} row={null} refs={refs} />;
  }
  if (detail.isError) {
    return <Alert testId={`${resource.path}-alert`}>{messageOf(detail.error)}</Alert>;
  }
  if (!detail.data) {
    return (
      <div aria-busy={true}>
        <Skeleton />
      </div>
    );
  }
  return <FormBody key={id} resource={resource} row={detail.data} refs={refs} />;
}

function FormBody({ resource, row, refs }: { resource: Resource; row: Row | null; refs: RefData }) {
  const editing = row !== null;
  const rowId = row ? String(row.id) : "";
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Values>(() => initialValues(resource, row));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: Row) =>
      editing
        ? request<Row>("PATCH", `/${resource.path}/${rowId}`, body)
        : request<Row>("POST", `/${resource.path}`, body),
    onSuccess: (saved) => {
      const savedId = String(saved.id);
      queryClient.setQueryData([resource.path, "detail", savedId], saved);
      void queryClient.invalidateQueries();
      navigate(`/ui/${resource.path}/${savedId}`);
    },
    onError: (error) => setFormError(messageOf(error)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const checked = buildBody(resource, editing, values);
    setErrors(checked.errors);
    setFormError(null);
    if (Object.keys(checked.errors).length > 0) return;
    save.mutate(checked.body);
  }

  const cancelTo = editing ? `/ui/${resource.path}/${rowId}` : `/ui/${resource.path}`;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.12 }}
      className="flex flex-col gap-4"
    >
      <h1 className="text-lg font-semibold">{editing ? `Edit ${resource.singular}` : `New ${resource.singular}`}</h1>
      <form onSubmit={submit} noValidate className="grid max-w-xl gap-3 rounded-lg border border-border bg-card p-4">
        {resource.fields.map((field) => {
          if (field.readonly) return null;
          const id = `${resource.path}-field-${field.name}`;
          if (editing && field.immutable) {
            return (
              <div key={field.name} className="flex flex-col gap-1">
                <span className="text-xs font-medium text-muted-foreground">{fieldLabel(field)}</span>
                <div id={id} data-testid={id} className="text-sm">
                  {formatValue(field, row?.[field.name], refs.lookups)}
                </div>
              </div>
            );
          }
          return (
            <FieldControl
              key={field.name}
              field={field}
              id={id}
              value={values[field.name] ?? ""}
              error={errors[field.name]}
              refs={refs}
              onChange={(next) => setValues((current) => ({ ...current, [field.name]: next }))}
            />
          );
        })}
        {formError && <Alert testId={`${resource.path}-form-error`}>{formError}</Alert>}
        <div className="flex gap-2">
          <Button type="submit" data-testid={`${resource.path}-submit`} disabled={save.isPending}>
            {editing ? "Save" : "Create"}
          </Button>
          <Button variant="outline" onClick={() => navigate(cancelTo)}>
            Cancel
          </Button>
        </div>
      </form>
    </motion.div>
  );
}

function FieldControl({
  field,
  id,
  value,
  error,
  refs,
  onChange,
}: {
  field: FieldDef;
  id: string;
  value: string;
  error: string | undefined;
  refs: RefData;
  onChange: (value: string) => void;
}) {
  const label = fieldLabel(field);
  const invalid = error ? true : undefined;
  const errorElement = error ? (
    <p id={`${id}-error`} className="text-xs text-destructive">
      {error}
    </p>
  ) : null;

  if (field.kind === "boolean") {
    return (
      <div className="flex flex-col gap-1">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            id={id}
            data-testid={id}
            checked={value === "true"}
            aria-invalid={invalid}
            onChange={(event) => onChange(event.target.checked ? "true" : "false")}
          />
          {label}
        </label>
        {errorElement}
      </div>
    );
  }

  let control: ReactNode;
  if (field.kind === "choice") {
    control = (
      <Select id={id} data-testid={id} aria-invalid={invalid} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {(field.choices ?? []).map((choice) => (
          <option key={choice} value={choice}>
            {choice}
          </option>
        ))}
      </Select>
    );
  } else if (field.kind === "reference") {
    const options = field.refTo ? (refs.options[field.refTo] ?? []) : [];
    control = (
      <Select id={id} data-testid={id} aria-invalid={invalid} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.text}
          </option>
        ))}
      </Select>
    );
  } else {
    control = (
      <Input
        id={id}
        data-testid={id}
        type="text"
        inputMode={field.kind === "number" ? "decimal" : undefined}
        aria-invalid={invalid}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {control}
      {errorElement}
    </div>
  );
}
