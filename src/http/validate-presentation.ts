// How a record is shown: `title` on a resource (which fields name a record), `tones` on a field with `values` or on a
// stateMachine (how each value is badged). `label` is checked with the limits (validate-limits.ts). One of
// HOUSE_VALIDATORS (src/http/spec.ts). Tolerates any shape (a message, never a crash).
import type { ApiSpec, Resource } from "./spec";

/** The colors of a badge, the same in every kit. */
export const TONES = ["success", "neutral", "warning", "danger", "info"] as const;
/** The most fields a title joins. */
export const MAX_TITLE_FIELDS = 3;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A `tones` object against the values it is for: every key a value, every tone one of TONES. */
function tonesErrors(at: string, tones: unknown, values: unknown): string[] {
  if (!isObject(tones)) return [`${at} must be an object like { "done": "success" }.`];
  const errors: string[] = [];
  const known = Array.isArray(values) ? (values as unknown[]).filter((v): v is string => typeof v === "string") : [];
  for (const [value, tone] of Object.entries(tones)) {
    if (!known.includes(value)) errors.push(`${at}: "${value}" is not one of the values (${known.join(", ")}).`);
    if (typeof tone !== "string" || !(TONES as readonly string[]).includes(tone)) errors.push(`${at}: the tone of "${value}" must be one of ${TONES.join(", ")}; got ${JSON.stringify(tone)}.`);
  }
  return errors;
}

function titleErrors(r: Resource): string[] {
  const raw = (r as unknown as { title?: unknown }).title;
  if (raw === undefined) return [];
  const names = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : undefined;
  if (!names || names.length === 0) return [`${r.name}.title must be a field name or an array of 1 to ${MAX_TITLE_FIELDS} field names.`];
  const errors: string[] = [];
  if (names.length > MAX_TITLE_FIELDS) errors.push(`${r.name}.title names ${names.length} fields; at most ${MAX_TITLE_FIELDS}.`);
  const fields = Array.isArray(r.fields) ? r.fields : [];
  const seen = new Set<unknown>();
  for (const name of names) {
    const f = fields.find((x) => x.name === name);
    if (typeof name !== "string" || !f) errors.push(`${r.name}.title names ${JSON.stringify(name)}, which is not a field of ${r.name}${fields.length ? ` (${fields.map((x) => x.name).join(", ")})` : ""}. A ref cannot be a title: name a field of this resource.`);
    else if (f.type !== "string" || f.values !== undefined || f.format === "date") errors.push(`${r.name}.title: ${name} must be a plain text field (not a number, a date or a field with values).`);
    if (seen.has(name)) errors.push(`${r.name}.title lists "${String(name)}" twice.`);
    seen.add(name);
  }
  return errors;
}

/** The `title` and `tones` of every resource. */
export function presentationErrors(spec: ApiSpec): string[] {
  const errors: string[] = [];
  for (const r of spec.resources) {
    errors.push(...titleErrors(r));
    const fields = Array.isArray(r.fields) ? r.fields : [];
    for (const f of fields) {
      const tones = (f as unknown as { tones?: unknown }).tones;
      if (tones === undefined) continue;
      if (f.values === undefined) errors.push(`${r.name}.${f.name}: tones only applies to a field with values.`);
      else errors.push(...tonesErrors(`${r.name}.${f.name}.tones`, tones, f.values));
    }
    const sm = isObject(r.stateMachine) ? r.stateMachine : undefined;
    if (sm && sm.tones !== undefined) {
      const field = fields.find((f) => f.name === sm.field);
      errors.push(...tonesErrors(`${r.name}.stateMachine.tones`, sm.tones, field?.values));
      if (field && (field as unknown as { tones?: unknown }).tones !== undefined) errors.push(`${r.name}: put the tones of ${field.name} either on the field or on the stateMachine, not both.`);
    }
  }
  return errors;
}
