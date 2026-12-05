import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { Alert, Button, Form, PageHeader, SelectField, TextField } from "panel-frame-ui";
import { fieldIssues } from "../shared/common.ts";
import { api, ApiError, queryClient } from "./api.ts";
import { Busy, displayOf, errorMessage, useAllRows } from "./common.tsx";
import { Link, navigate } from "./router.tsx";
import type { FieldDef, ResourceDef, Row } from "./resources.ts";

type Values = Record<string, string>;

/** Forms left half done, per form (a resource's new form, or one row's edit form). */
const useDrafts = create<{
  drafts: Record<string, Values>;
  set: (key: string, values: Values) => void;
  drop: (key: string) => void;
}>((set) => ({
  drafts: {},
  set: (key, values) => set((s) => ({ drafts: { ...s.drafts, [key]: values } })),
  drop: (key) =>
    set((s) => {
      const next = { ...s.drafts };
      delete next[key];
      return { drafts: next };
    }),
}));

function toValues(def: ResourceDef, row: Row | undefined, preset: URLSearchParams | undefined): Values {
  const out: Values = {};
  for (const f of def.fields) {
    if (f.computed) continue;
    const v = row ? row[f.name] : preset?.get(f.name);
    out[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return out;
}

function toPayload(def: ResourceDef, values: Values, editing: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (f.computed) continue;
    const raw = values[f.name] ?? "";
    const v = f.kind === "email" || f.kind === "date" ? raw.trim() : raw;
    if (v.trim() === "") {
      if (f.optional) {
        if (editing) out[f.name] = null;
        continue;
      }
      if (f.kind !== "text") continue;
    }
    if (f.kind === "number") {
      out[f.name] = /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : v;
    } else {
      out[f.name] = v;
    }
  }
  return out;
}

function RefOptions({ field }: { field: FieldDef }) {
  const rows = useAllRows(field.ref!);
  return (
    <>
      <option value=""></option>
      {(rows.data ?? []).map((r) => (
        <option key={r.id} value={r.id}>
          {displayOf(field.ref!, r, r.id)}
        </option>
      ))}
    </>
  );
}

export function FormPage({ def, id, search }: { def: ResourceDef; id?: string; search?: URLSearchParams }) {
  const editing = id !== undefined;
  const key = editing ? `${def.path}:${id}` : `${def.path}:new`;
  const row = useQuery({
    queryKey: [def.path, "one", id],
    queryFn: () => api<Row>("GET", `/${def.path}/${id}`),
    enabled: editing,
  });
  const draft = useDrafts((s) => s.drafts[key]);
  const setDraft = useDrafts((s) => s.set);
  const dropDraft = useDrafts((s) => s.drop);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (draft) return;
    if (editing && !row.data) return;
    setDraft(key, toValues(def, row.data, search));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, row.data, draft]);

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editing ? api<Row>("PATCH", `/${def.path}/${id}`, payload) : api<Row>("POST", `/${def.path}`, payload),
    onSuccess: (saved) => {
      dropDraft(key);
      queryClient.setQueryData([def.path, "one", saved.id], saved);
      navigate(`/${def.path}/${saved.id}`);
      void queryClient.invalidateQueries({
        predicate: (q) => !(q.queryKey[0] === def.path && q.queryKey[1] === "one" && q.queryKey[2] === saved.id),
      });
    },
    onError: (e) => {
      setFormError(errorMessage(e));
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) setAuthError(e.message);
    },
  });

  if (editing && row.isError) {
    return (
      <div className="app-stack">
        <PageHeader eyebrow={def.title} title={`${def.singular} not found`} />
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {errorMessage(row.error)}
        </Alert>
      </div>
    );
  }
  if ((editing && row.isPending) || !draft) return <Busy />;

  const values = draft;
  const change = (name: string, value: string) => {
    setDraft(key, { ...values, [name]: value });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setAuthError(null);
    const payload = toPayload(def, values, editing);
    const schema = editing && def.patchSchema ? def.patchSchema : def.createSchema;
    const result = schema.safeParse(payload);
    if (!result.success) {
      const issues = fieldIssues(result.error);
      setErrors(issues);
      if (issues._form) setFormError(issues._form);
      return;
    }
    setErrors({});
    save.mutate(payload);
  };

  const controlId = (f: FieldDef) => `${def.path}-field-${f.name}`;
  const title = editing ? `Edit ${displayOf(def.path, row.data, id ?? "")}` : `New ${def.singular.toLowerCase()}`;

  return (
    <div className="app-stack">
      <PageHeader eyebrow={<Link to={`/${def.path}`}>{def.title}</Link>} title={title} />
      {authError ? (
        <Alert tone="error" data-testid={`${def.path}-alert`}>
          {authError}
        </Alert>
      ) : null}
      <Form
        noValidate
        busy={save.isPending}
        onSubmit={onSubmit}
        error={formError ? <span data-testid={`${def.path}-form-error`}>{formError}</span> : undefined}
        actions={
          <>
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
          </>
        }
      >
        {def.fields
          .filter((f) => !f.computed)
          .map((f) => {
            const common = {
              id: controlId(f),
              "data-testid": controlId(f),
              label: f.label,
              name: f.name,
              error: errors[f.name],
              value: values[f.name] ?? "",
            };
            if (f.kind === "enum") {
              return (
                <SelectField key={f.name} {...common} onChange={(e) => change(f.name, e.target.value)}>
                  <option value=""></option>
                  {f.options!.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </SelectField>
              );
            }
            if (f.kind === "ref") {
              return (
                <SelectField key={f.name} {...common} onChange={(e) => change(f.name, e.target.value)}>
                  <RefOptions field={f} />
                </SelectField>
              );
            }
            return (
              <TextField
                key={f.name}
                {...common}
                type={f.kind === "email" ? "email" : "text"}
                placeholder={f.kind === "date" ? "YYYY-MM-DD" : f.name === "vendorUrl" ? "https://" : undefined}
                inputMode={f.kind === "number" ? "numeric" : undefined}
                onChange={(e) => change(f.name, e.target.value)}
              />
            );
          })}
      </Form>
    </div>
  );
}
