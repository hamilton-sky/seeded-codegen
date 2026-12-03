import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import type { ZodType } from "zod";
import { api, errorMessage } from "./api.ts";
import {
  displayOf,
  fetchRows,
  formatValue,
  labelFor,
  refPathsOf,
  useRefNames,
  type Row,
} from "./format.ts";
import { Link, navigate } from "./router.ts";
import { findResource, type FieldDef, type ResourceDef } from "./resources.ts";
import { applicationCreate, applicationUpdate } from "../shared/applications.ts";
import { candidateCreate, candidateUpdate } from "../shared/candidates.ts";
import { interviewCreate, interviewUpdate } from "../shared/interviews.ts";
import { openingCreate, openingUpdate } from "../shared/openings.ts";

// The same schemas the server uses, so the form checks what the API will check.
const schemas: Record<string, { create: ZodType; update: ZodType }> = {
  openings: { create: openingCreate, update: openingUpdate },
  candidates: { create: candidateCreate, update: candidateUpdate },
  applications: { create: applicationCreate, update: applicationUpdate },
  interviews: { create: interviewCreate, update: interviewUpdate },
};

type FormValue = string | boolean;

interface FormState {
  values: Record<string, FormValue>;
  errors: Record<string, string>;
  formError: string | null;
  setValue: (name: string, value: FormValue) => void;
  setErrors: (errors: Record<string, string>, formError: string | null) => void;
}

// One small store per form page, so a half-done form survives re-renders.
function createFormStore(values: Record<string, FormValue>) {
  return create<FormState>()((set) => ({
    values,
    errors: {},
    formError: null,
    setValue: (name, value) => set((state) => ({ values: { ...state.values, [name]: value } })),
    setErrors: (errors, formError) => set({ errors, formError }),
  }));
}

function initialValues(def: ResourceDef, row?: Row): Record<string, FormValue> {
  const values: Record<string, FormValue> = {};
  for (const field of def.fields) {
    if (field.kind === "server") continue;
    const current = row?.[field.name];
    if (field.kind === "boolean") {
      values[field.name] = current === true;
    } else {
      values[field.name] = current === undefined || current === null ? "" : String(current);
    }
  }
  return values;
}

// Turns the typed values into the request body. Empty optional text becomes null,
// and numbers keep what was typed when they are not numbers, so the schema reports them.
function toPayload(def: ResourceDef, values: Record<string, FormValue>, editing: boolean) {
  const out: Record<string, unknown> = {};
  for (const field of def.fields) {
    if (field.kind === "server") continue;
    if (editing && field.immutable) continue;
    const raw = values[field.name];
    if (field.kind === "boolean") {
      out[field.name] = raw === true;
      continue;
    }
    const text = typeof raw === "string" ? raw.trim() : "";
    if (field.kind === "number") {
      out[field.name] = text === "" ? undefined : Number(text);
      continue;
    }
    if (text === "") {
      out[field.name] = field.optional ? null : "";
      continue;
    }
    out[field.name] = text;
  }
  return out;
}

export function FormPage({ def, id }: { def: ResourceDef; id?: string }) {
  const p = def.path;
  const editing = id !== undefined;
  const existing = useQuery({
    queryKey: ["row", p, id],
    queryFn: () => api<Row>("GET", `${p}/${id}`),
    enabled: editing,
  });

  if (editing && existing.isPending) {
    return (
      <section className="page" aria-busy="true">
        <p>Loading…</p>
      </section>
    );
  }
  if (editing && existing.isError) {
    return (
      <section className="page">
        <div role="alert" data-testid={`${p}-alert`} className="alert">
          {errorMessage(existing.error)}
        </div>
      </section>
    );
  }
  return <FormBody key={id ?? "new"} def={def} id={id} row={existing.data} />;
}

function FormBody({ def, id, row }: { def: ResourceDef; id?: string; row?: Row }) {
  const p = def.path;
  const editing = id !== undefined;
  const qc = useQueryClient();
  const [useForm] = useState(() => createFormStore(initialValues(def, row)));
  const values = useForm((state) => state.values);
  const errors = useForm((state) => state.errors);
  const formError = useForm((state) => state.formError);
  const setValue = useForm((state) => state.setValue);
  const refName = useRefNames(refPathsOf(def.fields));

  const save = useMutation({
    mutationFn: (body: unknown) =>
      editing ? api<Row>("PATCH", `${p}/${id}`, body) : api<Row>("POST", p, body),
    onSuccess: (saved) => {
      void qc.invalidateQueries();
      navigate(`/ui/${p}/${saved.id}`);
    },
    onError: (failure) => useForm.getState().setErrors({}, errorMessage(failure)),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const schema = schemas[p][editing ? "update" : "create"];
    const parsed = schema.safeParse(toPayload(def, useForm.getState().values, editing));
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      let general: string | null = null;
      for (const issue of parsed.error.issues) {
        const key = issue.path.length > 0 ? String(issue.path[0]) : "";
        if (key) {
          if (!fieldErrors[key]) fieldErrors[key] = issue.message;
        } else {
          general = general ?? issue.message;
        }
      }
      useForm.getState().setErrors(fieldErrors, general);
      return;
    }
    useForm.getState().setErrors({}, null);
    save.mutate(parsed.data);
  };

  const renderField = (field: FieldDef): ReactNode => {
    const fid = `${p}-field-${field.name}`;
    const label = labelFor(field.name);
    const error = errors[field.name];

    if (editing && field.immutable) {
      return (
        <div className="field" key={field.name}>
          <span className="field-label">{label}</span>
          <span id={fid} data-testid={fid}>
            {formatValue(field, row?.[field.name], refName)}
          </span>
        </div>
      );
    }

    const current = values[field.name];
    const text = current === undefined || typeof current === "boolean" ? "" : current;
    const invalid = error ? true : undefined;
    let control: ReactNode;

    if (field.kind === "boolean") {
      control = (
        <input
          id={fid}
          data-testid={fid}
          type="checkbox"
          checked={current === true}
          aria-invalid={invalid}
          onChange={(event) => setValue(field.name, event.target.checked)}
        />
      );
    } else if (field.kind === "enum") {
      control = (
        <select
          id={fid}
          data-testid={fid}
          value={text}
          aria-invalid={invalid}
          onChange={(event) => setValue(field.name, event.target.value)}
        >
          <option value="" />
          {(field.options ?? []).map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      );
    } else if (field.kind === "ref") {
      control = (
        <RefSelect
          id={fid}
          refPath={field.ref ?? ""}
          value={text}
          invalid={invalid}
          onChange={(value) => setValue(field.name, value)}
        />
      );
    } else if (field.kind === "longtext") {
      control = (
        <textarea
          id={fid}
          data-testid={fid}
          rows={4}
          value={text}
          aria-invalid={invalid}
          onChange={(event) => setValue(field.name, event.target.value)}
        />
      );
    } else {
      control = (
        <input
          id={fid}
          data-testid={fid}
          type={field.kind === "email" ? "email" : "text"}
          value={text}
          aria-invalid={invalid}
          onChange={(event) => setValue(field.name, event.target.value)}
        />
      );
    }

    if (field.kind === "boolean") {
      return (
        <div className="field" key={field.name}>
          <label htmlFor={fid}>{label}</label>
          {control}
          {error ? <div id={`${fid}-error`} className="field-error">{error}</div> : null}
        </div>
      );
    }
    return (
      <div className="field" key={field.name}>
        <label htmlFor={fid}>{label}</label>
        {control}
        {error ? <div id={`${fid}-error`} className="field-error">{error}</div> : null}
      </div>
    );
  };

  return (
    <section className="page">
      <header className="page-head">
        <h1>{editing ? `Edit ${p} ${id}` : `New ${p}`}</h1>
      </header>

      {formError ? (
        <div role="alert" data-testid={`${p}-form-error`} className="alert">
          {formError}
        </div>
      ) : null}

      <form className="form" noValidate onSubmit={submit}>
        {def.fields.filter((field) => field.kind !== "server").map(renderField)}
        <div className="actions">
          <button type="submit" data-testid={`${p}-submit`} disabled={save.isPending}>
            {editing ? "Save" : "Create"}
          </button>
          <Link to={editing ? `/ui/${p}/${id}` : `/ui/${p}`}>Cancel</Link>
        </div>
      </form>
    </section>
  );
}

// A native select of every row of the referenced resource; the empty first option is no reference.
function RefSelect({
  id,
  refPath,
  value,
  invalid,
  onChange,
}: {
  id: string;
  refPath: string;
  value: string;
  invalid: boolean | undefined;
  onChange: (value: string) => void;
}) {
  const rows = useQuery({
    queryKey: ["rows", refPath, "all"],
    queryFn: () => fetchRows(refPath),
  });
  const refDef = findResource(refPath);
  return (
    <select
      id={id}
      data-testid={id}
      value={value}
      aria-invalid={invalid}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="" />
      {(rows.data ?? []).map((row) => (
        <option key={row.id} value={row.id}>
          {displayOf(refDef, row)}
        </option>
      ))}
    </select>
  );
}
