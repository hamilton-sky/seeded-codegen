// The house stack's field options, one of RESOURCE_VALIDATORS (src/http/spec.ts).
import type { ApiSpec, Resource } from "./spec";

/** A calendar date written YYYY-MM-DD (2031-02-30 is not one): the pattern, then the same day read back in UTC. */
export function isDateString(value: unknown): boolean {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(Date.parse(value) || 0).toISOString().slice(0, 10) === value;
}

/**
 * The house stack's field options, `format: "date"` and `values` (spec.md § Interfaces). Tolerates any shape (a
 * message, never a crash); a format on a non-string field is validateApiSpec's message, not repeated here.
 */
export function fieldOptionErrors(r: Resource, _spec: ApiSpec): string[] {
  const errors: string[] = [];
  for (const f of r.fields) {
    const at = `${r.name}.${f.name}`;
    const raw = f as unknown as { format?: unknown; values?: unknown };
    if (raw.format !== undefined && raw.format !== "email" && raw.format !== "date" && f.type === "string") {
      errors.push(`${at}: format must be "email" or "date"; got ${JSON.stringify(raw.format)}.`);
    }
    if (f.type === "string" && raw.format === "date" && typeof f.default === "string" && !isDateString(f.default)) {
      errors.push(`${at}: default must be a date written YYYY-MM-DD; got ${JSON.stringify(f.default)}.`);
    }
    if (raw.values === undefined) continue;
    // Tags take a list of values too (validate-kinds.ts checks it).
    if ((f.type as string) === "tags") continue;
    if (f.type !== "string") {
      errors.push(`${at}: values only apply to string fields.`);
      continue;
    }
    if (raw.format !== undefined) {
      errors.push(`${at}: use either format or values, not both.`);
      continue;
    }
    if (!Array.isArray(raw.values) || raw.values.length < 1 || raw.values.length > 50) {
      errors.push(`${at}: values must be an array of 1 to 50 distinct, non-blank strings.`);
      continue;
    }
    const seen = new Set<string>();
    const before = errors.length;
    raw.values.forEach((v: unknown, i: number) => {
      if (typeof v !== "string") errors.push(`${at}: values[${i}] must be a string; got ${JSON.stringify(v)}.`);
      else if (!v.trim()) errors.push(`${at}: values[${i}] is blank.`);
      else if (v.trim().replace(/\s+/g, " ") !== v) errors.push(`${at}: values[${i}] ${JSON.stringify(v)} has leading, trailing or repeated whitespace.`);
      else if (seen.has(v)) errors.push(`${at}: values[${i}] ${JSON.stringify(v)} is listed twice.`);
      else seen.add(v);
    });
    if (errors.length > before) continue;
    if (typeof f.default === "string" && !seen.has(f.default)) {
      errors.push(`${at}: default ${JSON.stringify(f.default)} is not one of the values: ${[...seen].join(", ")}.`);
    }
    if (f.unique && seen.size < 2) errors.push(`${at}: a unique field with values needs at least two values; it has one.`);
  }
  return errors;
}
