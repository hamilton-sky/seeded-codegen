import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { create } from "zustand";
import { Alert, Button, Card, Input, Label, PageHeader, Select, Skeleton, cn } from "../components/ui";
import { api, errorMessage, type Row } from "../lib/api";
import { keys, queryClient, useRefMaps } from "../lib/queries";
import { displayOf, fieldLabel, humanize, type FieldDef, type ResourceDef } from "../lib/resources";
import { Link, navigate, useLocation } from "../lib/router";

type Value = string | boolean;
type Values = Record<string, Value>;

/** Form drafts: a form left half done keeps its values while the desk looks elsewhere. */
interface FormDraftState {
  drafts: Record<string, Values>;
  set: (key: string, name: string, value: Value) => void;
  reset: (key: string, values: Values | null) => void;
}

const useFormDrafts = create<FormDraftState>((set) => ({
  drafts: {},
  set: (key, name, value) => set((s) => ({ drafts: { ...s.drafts, [key]: { ...s.drafts[key], [name]: value } } })),
  reset: (key, values) =>
    set((s) => {
      const drafts = { ...s.drafts };
      if (values) drafts[key] = values;
      else delete drafts[key];
      return { drafts };
    }),
}));

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

function editable(res: ResourceDef): FieldDef[] {
  return res.fields.filter((f) => !f.readOnly);
}

function initialValues(res: ResourceDef, row: Row | null, preset: URLSearchParams): Values {
  const out: Values = {};
  for (const f of editable(res)) {
    const v = row ? row[f.name] : preset.get(f.name);
    if (f.kind === "boolean") out[f.name] = v === true || v === "true";
    else out[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return out;
}

function validate(res: ResourceDef, values: Values): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of editable(res)) {
    if (f.kind === "boolean") continue;
    const v = String(values[f.name] ?? "").trim();
    if (!v) {
      if (f.required) errors[f.name] = `${fieldLabel(res, f.name)} is required`;
      continue;
    }
    if (f.kind === "number") {
      if (!NUMBER.test(v) || !Number.isFinite(Number(v))) errors[f.name] = `${fieldLabel(res, f.name)} must be a number`;
      else if (Number(v) <= 0) errors[f.name] = `${fieldLabel(res, f.name)} must be greater than 0`;
    }
    if (f.kind === "enum" && f.options && !f.options.includes(v)) {
      errors[f.name] = `${fieldLabel(res, f.name)} must be one of ${f.options.join(", ")}`;
    }
  }
  return errors;
}

function payload(res: ResourceDef, values: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of editable(res)) {
    const v = values[f.name];
    if (f.kind === "boolean") out[f.name] = v === true;
    else {
      const text = String(v ?? "").trim();
      if (!text) continue;
      out[f.name] = f.kind === "number" ? Number(text) : text;
    }
  }
  return out;
}

export function FormPage({ res, id }: { res: ResourceDef; id?: string }) {
  const row = useQuery({
    queryKey: keys.detail(res.path, id ?? ""),
    queryFn: () => api.get<Row>(`/${res.path}/${id}`),
    enabled: Boolean(id),
  });
  if (id && row.isPending) {
    return (
      <Card>
        <Skeleton rows={5} />
      </Card>
    );
  }
  if (id && row.isError) {
    return <Alert data-testid={`${res.path}-alert`}>{errorMessage(row.error)}</Alert>;
  }
  return <FormBody key={id ?? "new"} res={res} id={id} row={id ? (row.data ?? null) : null} />;
}

function FormBody({ res, id, row }: { res: ResourceDef; id?: string; row: Row | null }) {
  const { search } = useLocation();
  const draftKey = `${res.path}:${id ?? "new"}`;
  const [initial] = useState(() => initialValues(res, row, search));
  const draft = useFormDrafts((s) => s.drafts[draftKey]);
  const setValue = useFormDrafts((s) => s.set);
  const reset = useFormDrafts((s) => s.reset);
  const values: Values = { ...initial, ...draft };
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const refs = useRefMaps(res);

  // An edit always starts from the row as the server has it.
  useEffect(() => {
    if (id) reset(draftKey, null);
  }, [id, draftKey, reset]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      id ? api.patch<Row>(`/${res.path}/${id}`, body) : api.post<Row>(`/${res.path}`, body),
    onMutate: () => setFormError(null),
    onSuccess: (saved) => {
      queryClient.setQueryData(keys.detail(res.path, saved.id), saved);
      void queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === res.path && q.queryKey[1] === "detail" && q.queryKey[2] === saved.id),
      });
      reset(draftKey, null);
      navigate(`/ui/${res.path}/${saved.id}`);
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validate(res, values);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length > 0) {
      const first = Object.keys(found)[0];
      document.getElementById(`${res.path}-field-${first}`)?.focus();
      return;
    }
    save.mutate(payload(res, values));
  };

  const title = id ? `Edit ${displayOf(res.path, row ?? undefined) || res.singular}` : `New ${res.singular}`;

  return (
    <div className="max-w-2xl">
      <div className="mb-1 text-xs text-muted">
        <Link href={`/ui/${res.path}`} className="hover:text-fg">
          {res.title}
        </Link>
        <span className="mx-1">/</span>
        <span>{id ? "Edit" : "New"}</span>
      </div>
      <PageHeader title={title} />
      <Card className="p-4">
        <form noValidate onSubmit={submit} className="space-y-3">
          {formError && <Alert data-testid={`${res.path}-form-error`}>{formError}</Alert>}
          <div className="grid gap-3 sm:grid-cols-2">
            {editable(res).map((f) => {
              const fid = `${res.path}-field-${f.name}`;
              const err = errors[f.name];
              const common = {
                id: fid,
                "data-testid": fid,
                "aria-invalid": err ? true : undefined,
                "aria-describedby": err ? `${fid}-error` : undefined,
              };
              const onText = (v: string) => {
                setValue(draftKey, f.name, v);
                if (errors[f.name]) setErrors(({ [f.name]: _drop, ...rest }) => rest);
              };
              if (f.kind === "boolean") {
                return (
                  <div key={f.name} className="flex items-center gap-2 self-end pb-1.5 sm:col-span-2">
                    <input
                      {...common}
                      type="checkbox"
                      className="size-4 accent-[var(--pf-accent)]"
                      checked={values[f.name] === true}
                      onChange={(e) => setValue(draftKey, f.name, e.target.checked)}
                    />
                    <Label htmlFor={fid} className="text-[13px] text-fg">
                      {fieldLabel(res, f.name)}
                    </Label>
                  </div>
                );
              }
              return (
                <div key={f.name} className={cn("flex flex-col gap-1", f.kind === "ref" && "sm:col-span-2")}>
                  <Label htmlFor={fid}>
                    {fieldLabel(res, f.name)}
                  </Label>
                  {f.kind === "enum" ? (
                    <Select {...common} value={String(values[f.name] ?? "")} onChange={(e) => onText(e.target.value)}>
                      <option value=""></option>
                      {f.options?.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </Select>
                  ) : f.kind === "ref" && f.ref ? (
                    <Select {...common} value={String(values[f.name] ?? "")} onChange={(e) => onText(e.target.value)}>
                      <option value=""></option>
                      {(refs.options[f.ref as "trucks" | "shipments"] ?? []).map((o) => (
                        <option key={o.id} value={o.id}>
                          {displayOf(f.ref!, o)}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      {...common}
                      type="text"
                      inputMode={f.kind === "number" ? "decimal" : undefined}
                      value={String(values[f.name] ?? "")}
                      onChange={(e) => onText(e.target.value)}
                    />
                  )}
                  {err && (
                    <p id={`${fid}-error`} className="text-xs text-danger">
                      {err}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button
              variant="outline"
              onClick={() => navigate(id ? `/ui/${res.path}/${id}` : `/ui/${res.path}`)}
            >
              Cancel
            </Button>
            <Button type="submit" data-testid={`${res.path}-submit`} disabled={save.isPending}>
              {id ? "Save" : "Create"}
            </Button>
          </div>
        </form>
      </Card>
      <p className="mt-2 text-[11px] text-muted">
        {humanize(res.singular)} values are checked before anything is sent.
      </p>
    </div>
  );
}
