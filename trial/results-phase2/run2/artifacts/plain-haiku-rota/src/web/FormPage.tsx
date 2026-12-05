import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorText } from "./api.ts";
import { useLookups, useRow } from "./data.ts";
import { navigate, splitLocation, useLocationString } from "./router.tsx";
import {
  buildPayload,
  displayOf,
  fieldKind,
  fieldLabel,
  refTarget,
  valuesOf,
  type Lookups,
  type ResourceDef,
  type Row,
} from "./resources.ts";

// The new and edit forms for one resource.
export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const p = def.path;
  const existing = useRow(p, id ?? "", id !== undefined);
  const lookups = useLookups();
  const qc = useQueryClient();
  const [, search] = splitLocation(useLocationString());
  const [values, setValues] = useState<Record<string, string>>(() => {
    // A new sign-up may come from a shift's page: ?shiftId=...
    const incoming = new URLSearchParams(search);
    const out: Record<string, string> = {};
    for (const name of def.form) out[name] = id ? "" : (incoming.get(name) ?? "");
    return out;
  });
  const [loaded, setLoaded] = useState(id === undefined);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (existing.data && !loaded) {
      setValues(valuesOf(def, existing.data));
      setLoaded(true);
    }
  }, [existing.data, loaded, def]);

  const save = useMutation({
    mutationFn: (payload: Row) =>
      id ? api<Row>("PATCH", `/${p}/${id}`, payload) : api<Row>("POST", `/${p}`, payload),
    onSuccess: (row) => {
      qc.invalidateQueries();
      navigate(`/${p}/${row.id}`);
    },
    onError: (e) => setFormError(errorText(e)),
  });

  if (id && existing.error) {
    return (
      <section className="page">
        <div role="alert" className="alert" data-testid={`${p}-alert`}>
          {errorText(existing.error)}
        </div>
      </section>
    );
  }
  if (!loaded) {
    return (
      <section className="page" aria-busy="true">
        <div className="skeleton" />
      </section>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload = buildPayload(def, values);
    const parsed = def.schema.safeParse(payload);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !errs[key]) errs[key] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    save.mutate(payload);
  };

  return (
    <section className="page">
      <h1>{id ? `Edit ${def.singular}` : `New ${def.singular}`}</h1>
      {formError && (
        <div role="alert" className="alert" data-testid={`${p}-form-error`}>
          {formError}
        </div>
      )}
      <form className="form" noValidate onSubmit={submit}>
        {def.form.map((name) => (
          <FieldControl
            key={name}
            path={p}
            name={name}
            values={values}
            setValues={setValues}
            error={fieldErrors[name]}
            lookups={lookups}
          />
        ))}
        <div className="actions">
          <button type="submit" className="primary" data-testid={`${p}-submit`} disabled={save.isPending}>
            {id ? "Save" : "Create"}
          </button>
        </div>
      </form>
    </section>
  );
}

function FieldControl({
  path,
  name,
  values,
  setValues,
  error,
  lookups,
}: {
  path: string;
  name: string;
  values: Record<string, string>;
  setValues: (update: (prev: Record<string, string>) => Record<string, string>) => void;
  error: string | undefined;
  lookups: Lookups;
}) {
  const fid = `${path}-field-${name}`;
  const kind = fieldKind(name);
  const value = values[name] ?? "";
  const set = (v: string) => setValues((prev) => ({ ...prev, [name]: v }));
  const target = refTarget(name);

  let control;
  if (kind === "ref" && target) {
    control = (
      <select
        id={fid}
        data-testid={fid}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fid}-error` : undefined}
        onChange={(e) => set(e.target.value)}
      >
        <option value="" />
        {lookups[target].map((r) => (
          <option key={r.id} value={r.id}>
            {displayOf(target, r)}
          </option>
        ))}
      </select>
    );
  } else {
    control = (
      <input
        id={fid}
        data-testid={fid}
        type={kind === "email" ? "email" : "text"}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fid}-error` : undefined}
        onChange={(e) => set(e.target.value)}
      />
    );
  }

  return (
    <div className="field">
      <label htmlFor={fid}>{fieldLabel(name)}</label>
      {control}
      {error && (
        <p id={`${fid}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
