import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import {
  api,
  ApiError,
  checkNumber,
  displayValue,
  fieldLabel,
  navigate,
  queryClient,
  resourceOf,
  type Field,
  type Resource,
  type Row,
} from "./lib";
import { useRows } from "./table";
import { Alert, Button, Card, Input, Label, LinkButton, Loading, PageHeader, Select } from "./ui";

interface FormState {
  key: string;
  values: Record<string, string>;
  errors: Record<string, string>;
  formError: string | null;
  init: (key: string, values: Record<string, string>) => void;
  set: (name: string, value: string) => void;
  fail: (errors: Record<string, string>, formError: string | null) => void;
}

/** A half-done form survives moving away and back, until it is submitted. */
const useFormStore = create<FormState>((set) => ({
  key: "",
  values: {},
  errors: {},
  formError: null,
  init: (key, values) => set({ key, values, errors: {}, formError: null }),
  set: (name, value) =>
    set((s) => {
      const errors = { ...s.errors };
      delete errors[name];
      return { values: { ...s.values, [name]: value }, errors };
    }),
  fail: (errors, formError) => set({ errors, formError }),
}));

function RefOptions({ refPath }: { refPath: string }) {
  const res = resourceOf(refPath);
  const rows = useRows(refPath);
  return (
    <>
      {(rows.data ?? []).map((r) => (
        <option key={r.id} value={r.id}>
          {res ? displayValue(res, r) : r.id}
        </option>
      ))}
    </>
  );
}

export function FormPage({ res, id, search }: { res: Resource; id?: string; search: string }) {
  const editing = id !== undefined;
  const fields = res.fields.filter((f) => f.input !== false);
  const row = useQuery({
    queryKey: ["detail", res.path, id],
    queryFn: () => api<Row>("GET", `/${res.path}/${id}`),
    enabled: editing,
  });
  const { key, values, errors, formError, init, set, fail } = useFormStore();
  // An edit form always starts from the row as it is now; a new form keeps a half-done draft.
  const [mountId] = useState(() => Math.random().toString(36).slice(2));
  const formKey = editing ? `${res.path}/${id}/edit/${mountId}` : `${res.path}/new${search}`;

  useEffect(() => {
    if (key === formKey) return;
    if (editing) {
      if (!row.data) return;
      const v: Record<string, string> = {};
      for (const f of fields) v[f.name] = row.data[f.name] == null ? "" : String(row.data[f.name]);
      init(formKey, v);
    } else {
      const params = new URLSearchParams(search);
      const v: Record<string, string> = {};
      for (const f of fields) v[f.name] = params.get(f.name) ?? "";
      init(formKey, v);
    }
  }, [formKey, key, editing, row.data, search, fields, init]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      editing
        ? api<Row>("PATCH", `/${res.path}/${id}`, body)
        : api<Row>("POST", `/${res.path}`, body),
    onSuccess: async (saved) => {
      queryClient.setQueryData(["detail", res.path, saved.id], saved);
      await queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === "detail" && q.queryKey[2] === saved.id),
      });
      init("", {});
      navigate(`/ui/${res.path}/${saved.id}`);
    },
    onError: (e) => fail({}, e instanceof ApiError ? e.message : String(e)),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const body: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = values[f.name] ?? "";
      if (f.kind === "number") {
        const err = checkNumber(raw, f);
        if (err) errs[f.name] = err;
        else body[f.name] = Number(raw.trim());
      } else if (raw.trim() === "") {
        errs[f.name] = `${fieldLabel(f)} is required.`;
      } else {
        body[f.name] = f.kind === "text" ? raw.trim() : raw;
      }
    }
    if (Object.keys(errs).length > 0) {
      fail(errs, null);
      return;
    }
    fail({}, null);
    save.mutate(body);
  };

  const title = editing
    ? `Edit ${res.singular}`
    : `New ${res.singular}`;
  const back = editing ? `/ui/${res.path}/${id}` : `/ui/${res.path}`;

  if (editing && row.isPending) return <Loading rows={3} />;
  if (editing && row.isError)
    return <Alert data-testid={`${res.path}-alert`}>{row.error.message}</Alert>;

  const control = (f: Field) => {
    const cid = `${res.path}-field-${f.name}`;
    const common = {
      id: cid,
      "data-testid": cid,
      "aria-invalid": errors[f.name] ? true : undefined,
      "aria-describedby": errors[f.name] ? `${cid}-error` : undefined,
      value: values[f.name] ?? "",
    };
    if (f.kind === "enum")
      return (
        <Select {...common} onChange={(e) => set(f.name, e.target.value)}>
          <option value=""></option>
          {f.options?.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </Select>
      );
    if (f.kind === "ref" && f.ref)
      return (
        <Select {...common} onChange={(e) => set(f.name, e.target.value)}>
          <option value=""></option>
          <RefOptions refPath={f.ref} />
        </Select>
      );
    return (
      <Input
        {...common}
        type="text"
        inputMode={f.kind === "number" ? "decimal" : undefined}
        onChange={(e) => set(f.name, e.target.value)}
      />
    );
  };

  const hint = (f: Field) =>
    f.kind === "number" && f.max
      ? `More than 0, at most ${f.max}, up to ${f.decimals} decimals.`
      : null;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title={title}
        blurb={editing && row.data ? displayValue(res, row.data) : res.blurb}
      />
      <Card className="p-6">
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          {fields.map((f) => (
            <div key={f.name} className="flex flex-col gap-1.5">
              <Label htmlFor={`${res.path}-field-${f.name}`}>{fieldLabel(f)}</Label>
              {control(f)}
              {errors[f.name] ? (
                <p id={`${res.path}-field-${f.name}-error`} className="text-xs text-danger">
                  {errors[f.name]}
                </p>
              ) : (
                hint(f) && <p className="text-xs text-muted">{hint(f)}</p>
              )}
            </div>
          ))}
          {formError && (
            <Alert data-testid={`${res.path}-form-error`}>{formError}</Alert>
          )}
          <div className="flex gap-2 pt-1">
            <Button type="submit" data-testid={`${res.path}-submit`} disabled={save.isPending}>
              {editing ? "Save" : "Create"}
            </Button>
            <LinkButton variant="ghost" href={back}>
              Cancel
            </LinkButton>
          </div>
        </form>
      </Card>
    </div>
  );
}
