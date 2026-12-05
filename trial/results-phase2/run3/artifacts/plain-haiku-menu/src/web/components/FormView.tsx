import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import { api } from "../lib/api";
import { fieldLabel } from "../lib/format";
import type { Option } from "../lib/types";
import { Alert, Button, buttonVariants, inputClass } from "./ui";

export interface FormField {
  name: string;
  label?: string;
  kind: "text" | "money" | "qty" | "select" | "readonly";
  required?: boolean;
  options?: Option[];
  /** Largest allowed value, for money and quantity fields. */
  max?: number;
  /** Text shown for a readonly field. */
  display?: string;
}

interface FormViewProps {
  path: string;
  mode: "new" | "edit";
  id?: string;
  title: string;
  fields: FormField[];
  initial: Record<string, string>;
}

const MONEY = /^\d+(\.\d{1,2})?$/;
const QUANTITY = /^\d+(\.\d{1,3})?$/;

export function FormView({ path, mode, id, title, fields, initial }: FormViewProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation<{ id: string }, Error, Record<string, unknown>>({
    mutationFn: (payload) =>
      mode === "new"
        ? api.post<{ id: string }>(`/${path}`, payload)
        : api.patch<{ id: string }>(`/${path}/${id ?? ""}`, payload),
    onSuccess: async (row) => {
      await queryClient.invalidateQueries();
      navigate(`/${path}/${row.id}`);
    },
    onError: (err) => setFormError(err.message),
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const payload: Record<string, unknown> = {};
    const found: Record<string, string> = {};
    for (const field of fields) {
      if (field.kind === "readonly") {
        continue;
      }
      const raw = (values[field.name] ?? "").trim();
      if (raw === "") {
        if (field.required) {
          found[field.name] = "Required";
        }
        continue;
      }
      if (field.kind === "money" || field.kind === "qty") {
        const max = field.max ?? Number.POSITIVE_INFINITY;
        const number = Number(raw);
        const pattern = field.kind === "money" ? MONEY : QUANTITY;
        if (!pattern.test(raw) || number <= 0 || number > max) {
          found[field.name] =
            field.kind === "money"
              ? `Enter euros, more than 0 and at most ${max}, with at most two decimals`
              : `Enter an amount more than 0 and at most ${max}, with at most three decimals`;
        } else {
          payload[field.name] = number;
        }
      } else {
        payload[field.name] = raw;
      }
    }
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length === 0) {
      save.mutate(payload);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="mx-auto max-w-xl space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="font-serif text-2xl font-semibold tracking-tight">{title}</h1>
      </div>

      <div className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm">
        {fields.map((field) => {
          const controlId = `${path}-field-${field.name}`;
          const label = field.label ?? fieldLabel(field.name);
          const error = errors[field.name];
          if (field.kind === "readonly") {
            return (
              <div key={field.name} className="space-y-1.5">
                <span className="text-sm font-medium">{label}</span>
                <div id={controlId} data-testid={controlId} className="text-sm text-muted-foreground">
                  {field.display ?? ""}
                </div>
              </div>
            );
          }
          return (
            <div key={field.name} className="space-y-1.5">
              <label htmlFor={controlId} className="text-sm font-medium">
                {label}
              </label>
              {field.kind === "select" ? (
                <select
                  id={controlId}
                  data-testid={controlId}
                  className={inputClass}
                  value={values[field.name] ?? ""}
                  aria-invalid={error ? true : undefined}
                  onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}
                >
                  <option value="" />
                  {(field.options ?? []).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  id={controlId}
                  data-testid={controlId}
                  className={inputClass}
                  value={values[field.name] ?? ""}
                  aria-invalid={error ? true : undefined}
                  onChange={(event) => setValues({ ...values, [field.name]: event.target.value })}
                />
              )}
              {error && (
                <p id={`${controlId}-error`} className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {formError && <Alert testid={`${path}-form-error`}>{formError}</Alert>}

      <div className="flex items-center gap-2">
        <Button type="submit" data-testid={`${path}-submit`} disabled={save.isPending}>
          {mode === "new" ? "Create" : "Save"}
        </Button>
        <Link to={mode === "new" ? `/${path}` : `/${path}/${id ?? ""}`} className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
