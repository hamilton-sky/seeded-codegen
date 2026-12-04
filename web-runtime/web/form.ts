// The UI's form helpers: what a control holds, the body a form sends, and zod issues as field errors. Pure, so
// node --test can run it. Copied as is into every --ui app (src/web/runtime/form.ts).
import type { ZodType } from "zod";
import type { Body, FieldConfig } from "./config.ts";
import { formatDateTime, formatMoney, fromLocalInput, joinTags, splitTags, toLocalInput } from "./values.ts";

/** What each control holds: text for every control but a Checkbox (true or false) and a MultiSelect (the chosen ids). */
export type FormValues = Record<string, string | boolean | string[]>;

/** A decimal the way a person types it (`12`, `-1.5`, `.5`, `3e2`); nothing else is a number. */
const NUMBER = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

/**
 * A control's value as the field's type. A number control's text becomes a number only when it is one: empty is
 * left out (undefined), and anything else (`12abc`) stays text, so the zod check reports it and nothing sends NaN.
 */
export function coerce(field: FieldConfig, raw: string | boolean | string[]): unknown {
  if (typeof raw === "boolean" || typeof raw !== "string") return raw;
  if (field.kind === "datetime") return raw.trim() === "" ? undefined : fromLocalInput(raw.trim());
  if (field.kind === "money") return raw.trim() === "" ? undefined : raw.trim();
  if (field.kind === "tags") {
    const tags = splitTags(raw);
    return tags.length === 0 ? undefined : tags;
  }
  if (field.kind !== "number" && field.kind !== "integer" && field.kind !== "percent") return raw;
  const text = raw.trim();
  if (text === "") return undefined;
  return NUMBER.test(text) ? Number(text) : raw;
}

/** The controls' starting values: the defaults on create, the row's values on edit. */
export function initialValues(fields: FieldConfig[], row?: Body): FormValues {
  const values: FormValues = {};
  for (const f of fields) {
    const v = row ? row[f.name] : f.default;
    values[f.name] =
      f.kind === "boolean" ? v === true : f.kind === "links" ? (Array.isArray(v) ? v.map(String) : []) : v === undefined || v === null ? "" : f.kind === "datetime" ? toLocalInput(v) : f.kind === "tags" ? joinTags(v) : String(v);
  }
  return values;
}

/**
 * What a field that cannot be changed (an immutable field on edit) shows as text: `Yes`/`No` for a boolean, a ref's
 * parent by its display value when the parent's rows are loaded (else the id), any other value as it is.
 */
export function readOnlyText(field: FieldConfig, value: string | boolean | string[], options?: { id: string; label: string }[]): string {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map((id) => options?.find((o) => o.id === id)?.label ?? id).join(", ");
  if (field.kind === "ref") return options?.find((o) => o.id === value)?.label ?? value;
  // The control holds a datetime-local text; what the person reads is the same instant with its zone.
  if (field.kind === "datetime" && value !== "") return formatDateTime(fromLocalInput(value));
  if (field.kind === "money" && value !== "") return formatMoney(value, field.currency ?? "EUR", field.scale ?? 2);
  return value;
}

/**
 * The body a form sends. An empty optional text or number is left out (on PUT that clears it); an empty required
 * text is sent blank so the check names it. On edit an immutable field is never sent, and a server-set field never is
 * (an editOnly one is, on edit).
 */
export function formBody(fields: FieldConfig[], values: FormValues, mode: "create" | "edit"): Body {
  const body: Body = {};
  for (const f of fields) {
    if (mode === "edit" && f.immutable) continue;
    // A server-set field is never sent, but an editOnly one on edit.
    if (f.server === "readOnly" || (mode === "create" && f.server === "editOnly")) continue;
    const raw = values[f.name] ?? (f.kind === "boolean" ? false : "");
    const value = coerce(f, raw);
    if (value === undefined) continue;
    if (value === "" && !f.required && f.kind !== "boolean") continue;
    body[f.name] = value;
  }
  return body;
}

/** The first message zod gives per field (key "" for a problem with the whole body); empty when the body is valid. */
export function fieldErrors(schema: ZodType, values: unknown): Record<string, string> {
  const result = schema.safeParse(values);
  const errors: Record<string, string> = {};
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : "";
    if (!(key in errors)) errors[key] = issue.message;
  }
  return errors;
}
