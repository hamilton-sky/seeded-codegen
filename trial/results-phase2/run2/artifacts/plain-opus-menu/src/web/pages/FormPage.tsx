import { useEffect, useState, type FormEvent } from "react";
import { create } from "zustand";
import { useMutation } from "@tanstack/react-query";
import { fieldLabel } from "../components/RowTable";
import { Alert, Button, Card, Input, Label, LinkButton, PageHeader, Select, Skeleton } from "../components/ui";
import { api, navigate, useLocation, type Row } from "../lib/core";
import { keys, queryClient, refreshAll, useOne, useRefRows } from "../lib/data";
import type { FieldSpec, ResourceSpec } from "../resources";

/** The form left half done: values and field errors of the form being edited. */
interface FormDraftState {
  key: string;
  values: Record<string, string>;
  errors: Record<string, string>;
  reset: (key: string, values: Record<string, string>) => void;
  setValue: (name: string, value: string) => void;
  setErrors: (errors: Record<string, string>) => void;
}

const useFormDraft = create<FormDraftState>((set) => ({
  key: "",
  values: {},
  errors: {},
  reset: (key, values) => set({ key, values, errors: {} }),
  setValue: (name, value) =>
    set((s) => {
      const errors = { ...s.errors };
      delete errors[name];
      return { values: { ...s.values, [name]: value }, errors };
    }),
  setErrors: (errors) => set({ errors }),
}));

function check(f: FieldSpec, raw: string): string | null {
  const label = fieldLabel(f);
  const v = raw.trim();
  if (!v) return `${label} is required`;
  if (f.kind === "enum" && !f.options?.includes(v)) return `${label} must be one of ${f.options?.join(", ")}`;
  if (f.kind === "number") {
    if (!/^\d+(\.\d+)?$/.test(v)) return `${label} must be a number`;
    const decimals = v.includes(".") ? v.split(".")[1]!.replace(/0+$/, "").length : 0;
    if (decimals > (f.decimals ?? 2)) return `${label} can have at most ${f.decimals} decimals`;
    const n = Number(v);
    if (!(n > (f.min ?? 0))) return `${label} must be more than ${f.min ?? 0}`;
    if (f.max !== undefined && n > f.max) return `${label} must be at most ${f.max}`;
  }
  return null;
}

export function FormPage({ spec, id }: { spec: ResourceSpec; id?: string }) {
  const editing = id !== undefined;
  const one = useOne(spec.path, id ?? "", editing);
  const row = editing ? one.data : undefined;
  if (editing && one.isPending) {
    return (
      <div>
        <PageHeader title={`Edit ${spec.singular}`} />
        <Skeleton rows={4} />
      </div>
    );
  }
  if (editing && one.isError) {
    return (
      <div>
        <PageHeader title={`Edit ${spec.singular}`} />
        <Alert data-testid={`${spec.path}-alert`}>{one.error.message}</Alert>
      </div>
    );
  }
  return <FormBody key={id ?? "new"} spec={spec} id={id} row={row} />;
}

function FormBody({ spec, id, row }: { spec: ResourceSpec; id?: string; row?: Row }) {
  const { search } = useLocation();
  const inputs = spec.fields.filter((f) => f.input);
  const formKey = `${spec.path}:${id ?? "new"}`;
  const { key, values, errors, reset, setValue, setErrors } = useFormDraft();
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const init: Record<string, string> = {};
    for (const f of inputs) {
      const v = row ? row[f.name] : search.get(f.name);
      init[f.name] = v === null || v === undefined ? "" : String(v);
    }
    reset(formKey, init);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id ? api<Row>("PATCH", `/${spec.path}/${id}`, body) : api<Row>("POST", `/${spec.path}`, body),
    onSuccess: async (saved) => {
      queryClient.setQueryData(keys.one(spec.path, saved.id), saved);
      reset("", {});
      void refreshAll();
      navigate(`/ui/${spec.path}/${saved.id}`);
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const ready = key === formKey;
  const v = (name: string) => (ready ? (values[name] ?? "") : "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const errs: Record<string, string> = {};
    const body: Record<string, unknown> = {};
    for (const f of inputs) {
      const raw = v(f.name);
      const problem = check(f, raw);
      if (problem) errs[f.name] = problem;
      else body[f.name] = f.kind === "number" ? Number(raw.trim()) : raw.trim();
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;
    save.mutate(body);
  };

  const backHref = id ? `/ui/${spec.path}/${id}` : `/ui/${spec.path}`;

  return (
    <div className="max-w-2xl">
      <PageHeader
        title={id ? `Edit ${spec.singular}` : `New ${spec.singular}`}
        subtitle={row ? String(row.name ?? row.id) : spec.blurb}
      />
      <Card className="p-6">
        <form onSubmit={submit} noValidate className="space-y-5">
          {formError ? (
            <Alert data-testid={`${spec.path}-form-error`}>{formError}</Alert>
          ) : null}
          {inputs.map((f) => (
            <FieldControl
              key={f.name}
              spec={spec}
              field={f}
              value={v(f.name)}
              error={ready ? errors[f.name] : undefined}
              onChange={(val) => setValue(f.name, val)}
            />
          ))}
          <div className="flex gap-2 pt-2">
            <Button type="submit" data-testid={`${spec.path}-submit`} disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
            <LinkButton variant="ghost" href={backHref}>
              Cancel
            </LinkButton>
          </div>
        </form>
      </Card>
    </div>
  );
}

function FieldControl({
  spec,
  field,
  value,
  error,
  onChange,
}: {
  spec: ResourceSpec;
  field: FieldSpec;
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  const id = `${spec.path}-field-${field.name}`;
  const common = {
    id,
    "data-testid": id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error` : undefined,
  } as const;
  const refs = useRefRows(field.ref);
  let control;
  if (field.kind === "enum") {
    control = (
      <Select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value=""></option>
        {field.options!.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </Select>
    );
  } else if (field.kind === "ref") {
    const rows = field.ref ? (refs.data ?? []) : [];
    control = (
      <Select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value=""></option>
        {rows.map((r) => (
          <option key={r.id} value={r.id}>
            {String(r.name ?? r.id)}
          </option>
        ))}
        {value && !rows.some((r) => r.id === value) ? <option value={value}>{value}</option> : null}
      </Select>
    );
  } else {
    control = (
      <Input
        {...common}
        type="text"
        inputMode={field.kind === "number" ? "decimal" : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{fieldLabel(field)}</Label>
      {control}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
