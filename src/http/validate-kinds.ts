// The house stack's field kinds beyond text, number, boolean, date and email (spec.md § Interfaces): `datetime`, `text`,
// `money`, `url`, `phone`, `percent` and `tags`, and where a resource may use them (filters, sort, compare, unique). One of
// HOUSE_VALIDATORS (src/http/spec.ts). Tolerates any shape (a message, never a crash); messages are written for the model
// to read and fix.
import { filterMatch, filterName } from "./filters";
import { CURRENCIES, isPhone, MONEY_MAX_MINOR, minorOf, scaleOf, TAGS_DEFAULT_MAX, URL_PATTERN } from "../model/formats";
import type { ApiSpec, Field, Resource } from "./spec";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** The types of this file. */
export const PHASE2_TYPES = ["datetime", "text", "money", "url", "phone", "percent", "tags"] as const;
/** The most a percent field may hold: what numeric(7,2) holds. */
export const PERCENT_LIMIT = 99999.99;
const MAX_ITEMS = 50;

/** The kinds an exact-match filter cannot take, and why. */
const NOT_FILTERABLE: Record<string, string> = {
  text: "long text is not matched exactly",
  datetime: 'an instant is filtered by range: write the filter as { "field": "<name>", "match": "range" }',
  money: 'an amount is filtered by range: write the filter as { "field": "<name>", "match": "range" }',
  tags: "tags are filtered by the tags a row has (a later release adds it)",
};
/** The kinds that take a range filter and no other (a percent is a plain number, so it takes any). */
const RANGE_ONLY = new Set(["datetime", "money"]);

/** One field's checks. */
function fieldErrors(r: Resource, f: Field): string[] {
  const at = `${r.name}.${f.name}`;
  const raw = f as unknown as Record<string, unknown>;
  const errors: string[] = [];
  const type = f.type as string;
  const own = (PHASE2_TYPES as readonly string[]).includes(type);

  if (raw.currency !== undefined && type !== "money") errors.push(`${at}: currency only applies to a money field.`);
  for (const key of ["minItems", "maxItems"]) if (raw[key] !== undefined && type !== "tags") errors.push(`${at}: ${key} only applies to a tags field.`);
  if (!own) return errors;

  if (type !== "tags" && raw.values !== undefined) errors.push(`${at}: values apply to a string field, or to tags (the list a tag may be).`);
  if (f.unique && (type === "text" || type === "tags")) errors.push(`${at}: a ${type} field cannot be unique; ${type === "text" ? "long text is not indexed" : "use a ref to a resource of its own"}.`);

  if (type === "phone") for (const key of ["minLength", "maxLength"]) if (raw[key] !== undefined) errors.push(`${at}: a phone number is 7 to 20 characters; ${key} does not apply.`);
  if (type === "datetime") for (const key of ["minLength", "maxLength", "min", "max", "exclusiveMin", "exclusiveMax"]) if (raw[key] !== undefined) errors.push(`${at}: ${key} does not apply to a datetime; compare it with another datetime in the resource's compare.`);
  if (type === "url" && Number.isInteger(raw.maxLength) && (raw.maxLength as number) > 2048) errors.push(`${at}: a web address is at most 2048 characters; maxLength ${String(raw.maxLength)} is more.`);

  if (type === "money") {
    if (typeof raw.currency !== "string" || !CURRENCIES.includes(raw.currency)) {
      errors.push(`${at}: a money field needs a currency, an ISO 4217 code: ${CURRENCIES.join(", ")}; got ${JSON.stringify(raw.currency)}.`);
    } else {
      const scale = scaleOf(raw.currency);
      for (const key of ["min", "max", "exclusiveMin", "exclusiveMax"]) {
        const v = raw[key];
        if (v === undefined) continue;
        if (!isNumber(v) || minorOf(v, scale) === undefined || Math.abs(minorOf(v, scale)!) > MONEY_MAX_MINOR) errors.push(`${at}: ${key} must be an amount with at most ${scale} decimals (${raw.currency}); got ${JSON.stringify(v)}.`);
      }
      if (f.default !== undefined) {
        const d = f.default;
        if ((typeof d !== "number" && typeof d !== "string") || minorOf(d, scale) === undefined) errors.push(`${at}: default must be an amount with at most ${scale} decimals (${raw.currency}), like 12.50; got ${JSON.stringify(d)}.`);
        else if (isNumber(f.min) && minorOf(d, scale)! < minorOf(f.min, scale)!) errors.push(`${at}: default ${JSON.stringify(d)} is below min ${f.min}.`);
        else if (isNumber(f.max) && minorOf(d, scale)! > minorOf(f.max, scale)!) errors.push(`${at}: default ${JSON.stringify(d)} is above max ${f.max}.`);
      }
    }
    if (isNumber(f.min) && isNumber(f.exclusiveMin)) errors.push(`${at}: use either min or exclusiveMin, not both.`);
    if (isNumber(f.max) && isNumber(f.exclusiveMax)) errors.push(`${at}: use either max or exclusiveMax, not both.`);
  }

  if (type === "percent") {
    for (const key of ["min", "max", "exclusiveMin", "exclusiveMax"]) {
      const v = raw[key];
      if (v === undefined) continue;
      if (!isNumber(v) || Math.abs(v) > PERCENT_LIMIT || Math.abs(v * 100 - Math.round(v * 100)) > 1e-7) errors.push(`${at}: ${key} must be a number with at most 2 decimals and at most ${PERCENT_LIMIT} either way; got ${JSON.stringify(v)}.`);
    }
    if (isNumber(f.min) && isNumber(f.exclusiveMin)) errors.push(`${at}: use either min or exclusiveMin, not both.`);
    if (isNumber(f.max) && isNumber(f.exclusiveMax)) errors.push(`${at}: use either max or exclusiveMax, not both.`);
    const lo = isNumber(f.min) ? f.min : isNumber(f.exclusiveMin) ? f.exclusiveMin : 0;
    const hi = isNumber(f.max) ? f.max : isNumber(f.exclusiveMax) ? f.exclusiveMax : 100;
    if (lo > hi || (lo === hi && (f.exclusiveMin !== undefined || f.exclusiveMax !== undefined))) errors.push(`${at}: no percentage is between ${lo} and ${hi}; a percent is 0 to 100 unless min and max say otherwise.`);
    if (f.default !== undefined) {
      const d = f.default;
      if (!isNumber(d) || Math.abs(d * 100 - Math.round(d * 100)) > 1e-7) errors.push(`${at}: default must be a number with at most 2 decimals; got ${JSON.stringify(d)}.`);
      else if (d < lo || d > hi || (f.exclusiveMin !== undefined && d <= f.exclusiveMin) || (f.exclusiveMax !== undefined && d >= f.exclusiveMax)) errors.push(`${at}: default ${d} is outside the limits (${lo} to ${hi}).`);
    }
  }

  if (type === "url" || type === "phone" || type === "text") {
    if (f.default !== undefined) {
      const d = f.default;
      if (typeof d !== "string") errors.push(`${at}: default must be text.`);
      else if (type === "url" && !URL_PATTERN.test(d)) errors.push(`${at}: default must be a web address starting with http:// or https://; got ${JSON.stringify(d)}.`);
      else if (type === "phone" && !isPhone(d)) errors.push(`${at}: default must be a phone number, like +44 20 7946 0000; got ${JSON.stringify(d)}.`);
    }
  }

  if (type === "datetime" && f.default !== undefined) errors.push(`${at}: a datetime has no default; a client sends it (use an optional field to leave it out).`);

  if (type === "tags") {
    if (f.default !== undefined) errors.push(`${at}: tags have no default; use an optional field to leave them out.`);
    for (const key of ["minItems", "maxItems"]) {
      const v = raw[key];
      if (v !== undefined && (!Number.isInteger(v) || (v as number) < (key === "minItems" ? 0 : 1) || (v as number) > MAX_ITEMS)) errors.push(`${at}: ${key} must be a whole number from ${key === "minItems" ? 0 : 1} to ${MAX_ITEMS}; got ${JSON.stringify(v)}.`);
    }
    const min = Number.isInteger(raw.minItems) ? (raw.minItems as number) : 0;
    const max = Number.isInteger(raw.maxItems) ? (raw.maxItems as number) : TAGS_DEFAULT_MAX;
    if (min > max) errors.push(`${at}: minItems ${min} is more than maxItems ${max}.`);
    if (Array.isArray(raw.values)) {
      if (raw.values.length < 1 || raw.values.length > MAX_ITEMS) errors.push(`${at}: values must be 1 to ${MAX_ITEMS} distinct, non-blank strings.`);
      else if (raw.values.some((v) => typeof v !== "string" || !v.trim() || v.trim().replace(/\s+/g, " ") !== v)) errors.push(`${at}: values must be non-blank strings with no leading, trailing or repeated whitespace.`);
      else if (new Set(raw.values).size !== raw.values.length) errors.push(`${at}: values lists a tag twice.`);
      else if (min > raw.values.length) errors.push(`${at}: minItems ${min} is more than the ${raw.values.length} values there are.`);
    } else if (raw.values !== undefined) errors.push(`${at}: values must be an array of strings.`);
  }
  return errors;
}

/** The kinds' rules on every field, and the filters, sort and title of each resource that name one. */
export function kindErrors(spec: ApiSpec): string[] {
  const errors: string[] = [];
  for (const r of spec.resources) {
    const fields = Array.isArray(r.fields) ? r.fields : [];
    for (const f of fields) if (isObject(f)) errors.push(...fieldErrors(r, f));
    const byName = new Map(fields.map((f) => [f.name, f]));
    for (const entry of Array.isArray(r.filters) ? r.filters : []) {
      const name = filterName(entry);
      const type = (byName.get(name)?.type as string) ?? "";
      const why = RANGE_ONLY.has(type) && filterMatch(entry) === "range" ? undefined : NOT_FILTERABLE[type];
      if (why) errors.push(`${r.name}: filter "${name}" is ${byName.get(name)!.type}; ${why}. Leave it out of filters.`);
    }
    const sortField = isObject(r.sort) ? byName.get(String((r.sort as { field?: unknown }).field)) : undefined;
    if (sortField && (sortField.type === "tags" || sortField.type === "text")) errors.push(`${r.name}: sort field "${sortField.name}" is ${sortField.type}, which has no order to sort by.`);
  }
  return errors;
}
