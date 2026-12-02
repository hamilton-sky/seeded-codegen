import { useState, type FormEvent } from "react";
import type { ZodType } from "zod";
import { messageOf } from "./load.ts";
import { useRouter } from "./router.tsx";

export type FieldDef = {
  name: string;
  label: string;
  kind: "text" | "number" | "select";
  options?: { value: string; label: string }[];
};

type Props = {
  path: string;
  fields: FieldDef[];
  schema: ZodType;
  initial: Record<string, string>;
  submitLabel: string;
  // Sends the payload and returns the page to go to next.
  send: (payload: Record<string, unknown>) => Promise<string>;
};

// Text values stay as typed; a number field is sent as a number, or left out when empty.
function buildPayload(fields: FieldDef[], values: Record<string, string>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = (values[field.name] ?? "").trim();
    if (raw === "") payload[field.name] = undefined;
    else payload[field.name] = field.kind === "number" ? Number(raw) : raw;
  }
  return payload;
}

export function ResourceForm({ path, fields, schema, initial, submitLabel, send }: Props) {
  const { navigate } = useRouter();
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = buildPayload(fields, values);
    const checked = schema.safeParse(payload);
    if (!checked.success) {
      const errors: Record<string, string> = {};
      let general: string | undefined;
      for (const issue of checked.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (fields.some((field) => field.name === key)) errors[key] ??= issue.message;
        else general ??= issue.message;
      }
      setFieldErrors(errors);
      setFormError(general);
      return;
    }
    setFieldErrors({});
    setFormError(undefined);
    setSaving(true);
    try {
      navigate(await send(payload));
    } catch (err) {
      setFormError(messageOf(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      {formError && (
        <p className="alert" data-testid={`${path}-form-error`}>
          {formError}
        </p>
      )}
      {fields.map((field) => {
        const id = `${path}-field-${field.name}`;
        const error = fieldErrors[field.name];
        const value = values[field.name] ?? "";
        const onChange = (next: string) => setValues((prev) => ({ ...prev, [field.name]: next }));
        return (
          <div className="field" key={field.name}>
            <label htmlFor={id}>{field.label}</label>
            {field.kind === "select" ? (
              <select
                id={id}
                data-testid={id}
                value={value}
                aria-invalid={error ? "true" : undefined}
                onChange={(event) => onChange(event.target.value)}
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
                id={id}
                data-testid={id}
                type="text"
                value={value}
                aria-invalid={error ? "true" : undefined}
                onChange={(event) => onChange(event.target.value)}
              />
            )}
            {error && (
              <p id={`${id}-error`} className="field-error">
                {error}
              </p>
            )}
          </div>
        );
      })}
      <div className="actions">
        <button type="submit" data-testid={`${path}-submit`} disabled={saving}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
