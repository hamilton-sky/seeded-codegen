// The house stack's attachments and CSV: `accept` and `maxBytes` on a `file` or `image` field, and `csv` on a resource.
// One of HOUSE_VALIDATORS (src/http/spec.ts). Tolerates any shape (a message, never a crash); messages are written for the
// model to read and fix.
import { filterName } from "./filters";
import { ruleErrors } from "./business";
import type { ApiSpec, Field, Resource } from "./spec";
import { MAX_BYTES_LIMIT } from "../model/files";

/** The most types a field may list. */
const MAX_ACCEPT = 20;
const MIME = /^[a-z][a-z0-9.+-]*\/([a-z0-9][a-z0-9.+-]*|\*)$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isFile = (f: Field): boolean => f.type === "file" || f.type === "image";

/** The JSON Schema of what this file adds to a field and a resource (src/http/house-schema.ts merges it in). */
export const FILES_SCHEMA = {
  fieldTypes: ["file", "image"],
  field: {
    accept: { type: "array", minItems: 1, maxItems: MAX_ACCEPT, items: { type: "string", pattern: MIME.source } },
    maxBytes: { type: "integer", minimum: 1, maximum: MAX_BYTES_LIMIT },
  },
  resource: {
    csv: {
      type: "object",
      additionalProperties: false,
      properties: {
        export: { type: "boolean" },
        import: { type: "boolean" },
        exportRule: { type: "array", minItems: 1, items: { type: "string" } },
        importRule: { type: "array", minItems: 1, items: { type: "string" } },
      },
    },
  },
} as const;

function fieldErrors(r: Resource, f: Field): string[] {
  const at = `${r.name}.${f.name}`;
  const raw = f as unknown as Record<string, unknown>;
  const errors: string[] = [];
  if (!isFile(f)) {
    for (const key of ["accept", "maxBytes"]) if (raw[key] !== undefined) errors.push(`${at}: ${key} only applies to file and image fields.`);
    return errors;
  }
  for (const key of ["default", "unique", "values", "format", "min", "max", "exclusiveMin", "exclusiveMax", "minLength", "maxLength", "readOnly"])
    if (raw[key] !== undefined) errors.push(`${at}: ${key} does not apply to a ${f.type} field; it holds the id of an upload.`);
  if (raw.accept !== undefined) {
    const accept = raw.accept;
    if (!Array.isArray(accept) || accept.length < 1 || accept.length > MAX_ACCEPT) errors.push(`${at}: accept must be a list of 1 to ${MAX_ACCEPT} content types, like ["application/pdf", "image/*"].`);
    else {
      const seen = new Set<string>();
      accept.forEach((t: unknown, i) => {
        if (typeof t !== "string" || !MIME.test(t)) errors.push(`${at}: accept[${i}] ${JSON.stringify(t)} is not a content type like application/pdf or a family like image/*.`);
        else if (seen.has(t)) errors.push(`${at}: accept lists ${t} twice.`);
        else seen.add(t);
        if (f.type === "image" && typeof t === "string" && !t.startsWith("image/")) errors.push(`${at}: an image field takes only image types; ${t} belongs on a file field.`);
      });
    }
  }
  if (raw.maxBytes !== undefined && (!Number.isInteger(raw.maxBytes) || (raw.maxBytes as number) < 1 || (raw.maxBytes as number) > MAX_BYTES_LIMIT))
    errors.push(`${at}: maxBytes must be a whole number of bytes from 1 to ${MAX_BYTES_LIMIT} (100 MB); got ${JSON.stringify(raw.maxBytes)}.`);
  return errors;
}

function csvErrors(r: Resource, spec: ApiSpec): string[] {
  const raw = (r as unknown as { csv?: unknown }).csv;
  if (raw === undefined) return [];
  const at = `${r.name}.csv`; // the path ruleErrors names
  if (!isObject(raw)) return [`${r.name}: csv must be an object like { "export": true, "import": true }.`];
  const errors: string[] = [];
  for (const key of Object.keys(raw)) if (!["export", "import", "exportRule", "importRule"].includes(key)) errors.push(`${r.name}: csv has the key "${key}"; it has export, import, exportRule and importRule.`);
  for (const key of ["export", "import"]) if (raw[key] !== undefined && typeof raw[key] !== "boolean") errors.push(`${r.name}: csv.${key} must be true or false.`);
  if (raw.export !== true && raw.import !== true) errors.push(`${r.name}: csv turns nothing on; set export or import to true, or remove csv.`);
  const ops = Array.isArray(r.operations) ? r.operations : [];
  if (raw.export === true && !ops.includes("list")) errors.push(`${r.name}: csv.export needs the "list" operation: an export is the list, as a spreadsheet.`);
  if (raw.import === true && !ops.includes("create")) errors.push(`${r.name}: csv.import needs the "create" operation: an import creates rows.`);
  const roles = isObject(spec.auth) && Array.isArray((spec.auth as { roles?: unknown }).roles) ? ((spec.auth as { roles: string[] }).roles) : null;
  for (const [key, on] of [["exportRule", "export"], ["importRule", "import"]] as const) {
    if (raw[key] === undefined) continue;
    if (raw[on] !== true) errors.push(`${r.name}: csv.${key} is for ${on}, which is not turned on.`);
    else if (roles === null) errors.push(`${r.name}: csv.${key} needs "auth" at the top of the spec.`);
    else errors.push(...ruleErrors(`${at}.${key}`, raw[key], roles, false, false));
  }
  return errors;
}

/** Everything attachments and CSV add to validation: the field options, where a file field may not be used, CSV, and the path /files. */
export function fileErrors(spec: ApiSpec): string[] {
  const errors: string[] = [];
  const resources = spec.resources.filter(isObject as unknown as (r: Resource) => r is Resource);
  let holdsFiles = false;
  for (const r of resources) {
    const fields = Array.isArray(r.fields) ? r.fields : [];
    for (const f of fields) {
      if (!isObject(f)) continue;
      errors.push(...fieldErrors(r, f));
      if (isFile(f)) holdsFiles = true;
    }
    const files = new Set(fields.filter((f) => isObject(f) && isFile(f)).map((f) => f.name));
    for (const name of (Array.isArray(r.filters) ? r.filters : []).map(filterName)) if (files.has(name)) errors.push(`${r.name}: filter "${name}" is a ${fields.find((f) => f.name === name)!.type} field; a file is not found by its id.`);
    if (isObject(r.sort) && files.has(r.sort.field)) errors.push(`${r.name}: a list cannot be sorted by the ${r.sort.field} file field.`);
    for (const c of Array.isArray((r as { compare?: unknown }).compare) ? ((r as { compare: { left?: unknown; right?: unknown }[] }).compare) : [])
      if (isObject(c) && (files.has(c.left as string) || files.has(c.right as string))) errors.push(`${r.name}: a compare rule cannot use a file field.`);
    errors.push(...csvErrors(r, spec));
  }
  if (holdsFiles) for (const r of resources) if (r.path === "files") errors.push(`${r.name}: the path "files" is the app's upload route (POST /files, GET /files/:id) once a resource has a file or image field; choose another path.`);
  return errors;
}
