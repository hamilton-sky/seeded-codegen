// v2 spec: an HTTP CRUD API. As in v1, the AI model only fills in this object; it never writes code.

export type FieldType = "string" | "number" | "integer" | "boolean";
export type Operation = "create" | "list" | "get" | "replace" | "update" | "delete";

export type Field = {
  name: string;
  type: FieldType;
  /** May be left out on create and replace. */
  optional?: boolean;
  /** Used when the field is left out on create. A field with a default is not required on create. */
  default?: string | number | boolean;
  /** No two rows may share this value: 409 on conflict. */
  unique?: boolean;
  /** Numbers only: inclusive bounds. */
  min?: number;
  max?: number;
  /** Strings only. */
  format?: "email";
  /** Set on create, never changed after: 400 if sent to replace or update. */
  immutable?: boolean;
};

export type Ref = {
  /** The parent resource's name. */
  resource: string;
  /** The field on this resource holding the parent's id, e.g. "authorId". Always a required string. */
  field: string;
  /** restrict: deleting a parent that still has children is 409. cascade: children are deleted too. */
  onDelete: "restrict" | "cascade";
  /** Adds GET /<parent path>/:id/<this path> listing this resource's rows for that parent. */
  nestedList?: boolean;
};

/** POST /<path>/:id/<action> with {"<input>": integer} adds input to an integer field. */
export type Counter = { action: string; field: string; input: string; floor?: number; ceiling?: number };

export type Resource = {
  name: string;
  path: string;
  fields: Field[];
  refs: Ref[];
  operations: Operation[];
  /** Fields usable as exact-match query parameters on list. */
  filters: string[];
  sort?: { field: string; caseInsensitive?: boolean };
  /** When set, list takes limit/offset and returns {items, total}; otherwise list returns an array. */
  paginate?: { defaultLimit: number; maxLimit: number };
  counters: Counter[];
};

export type ApiSpec = { resources: Resource[] };

const fieldSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name", "type"],
  properties: {
    name: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
    type: { enum: ["string", "number", "integer", "boolean"] },
    optional: { type: "boolean" },
    default: { type: ["string", "number", "boolean"] },
    unique: { type: "boolean" },
    min: { type: "number" },
    max: { type: "number" },
    format: { enum: ["email"] },
    immutable: { type: "boolean" },
  },
} as const;

/** JSON Schema to hand the model as a structured-output schema. */
export const API_SPEC_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["resources"],
  properties: {
    resources: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "path", "fields", "refs", "operations", "filters", "counters"],
        properties: {
          name: { type: "string", pattern: "^[A-Z][A-Za-z0-9]*$" },
          path: { type: "string", pattern: "^[a-z][a-z0-9-]*$" },
          fields: { type: "array", items: fieldSchema },
          refs: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["resource", "field", "onDelete"],
              properties: {
                resource: { type: "string" },
                field: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
                onDelete: { enum: ["restrict", "cascade"] },
                nestedList: { type: "boolean" },
              },
            },
          },
          operations: { type: "array", items: { enum: ["create", "list", "get", "replace", "update", "delete"] } },
          filters: { type: "array", items: { type: "string" } },
          sort: {
            type: "object",
            additionalProperties: false,
            required: ["field"],
            properties: { field: { type: "string" }, caseInsensitive: { type: "boolean" } },
          },
          paginate: {
            type: "object",
            additionalProperties: false,
            required: ["defaultLimit", "maxLimit"],
            properties: { defaultLimit: { type: "integer", minimum: 1 }, maxLimit: { type: "integer", minimum: 1 } },
          },
          counters: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["action", "field", "input"],
              properties: {
                action: { type: "string", pattern: "^[a-z][a-z0-9-]*$" },
                field: { type: "string" },
                input: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
                floor: { type: "integer" },
                ceiling: { type: "integer" },
              },
            },
          },
        },
      },
    },
  },
} as const;

/** Checks the schema cannot express. Messages are written for the model to read and fix. */
export function validateApiSpec(spec: ApiSpec): string[] {
  const errors: string[] = [];
  const names = new Set<string>();
  const paths = new Set<string>();
  for (const r of spec.resources) {
    if (names.has(r.name)) errors.push(`Resource "${r.name}" is declared twice.`);
    if (paths.has(r.path)) errors.push(`Path "${r.path}" is used twice.`);
    names.add(r.name);
    paths.add(r.path);
  }
  for (const r of spec.resources) {
    const fields = new Map<string, Field>();
    for (const f of r.fields) {
      if (f.name === "id") errors.push(`${r.name}.id is generated; remove it from fields.`);
      if (fields.has(f.name)) errors.push(`${r.name}.${f.name} is declared twice.`);
      fields.set(f.name, f);
      const numeric = f.type === "number" || f.type === "integer";
      if ((f.min !== undefined || f.max !== undefined) && !numeric) errors.push(`${r.name}.${f.name}: min/max only apply to number or integer fields.`);
      if (f.min !== undefined && f.max !== undefined && f.min > f.max) errors.push(`${r.name}.${f.name}: min is greater than max.`);
      if (f.format && f.type !== "string") errors.push(`${r.name}.${f.name}: format only applies to string fields.`);
      if (f.default !== undefined) {
        const t = typeof f.default;
        const ok = f.type === "string" ? t === "string" : f.type === "boolean" ? t === "boolean" : t === "number" && (f.type !== "integer" || Number.isInteger(f.default));
        if (!ok) errors.push(`${r.name}.${f.name}: default must be a ${f.type}.`);
        if (f.optional) errors.push(`${r.name}.${f.name}: use either optional or default, not both.`);
      }
      if (f.unique && f.optional) errors.push(`${r.name}.${f.name}: a unique field cannot be optional.`);
    }
    for (const ref of r.refs) {
      if (!names.has(ref.resource)) errors.push(`${r.name} refers to unknown resource "${ref.resource}". Known: ${[...names].join(", ")}.`);
      if (ref.resource === r.name) errors.push(`${r.name} cannot refer to itself.`);
      if (fields.has(ref.field)) errors.push(`${r.name}.${ref.field} is the ref field for ${ref.resource}; remove it from fields.`);
      fields.set(ref.field, { name: ref.field, type: "string", immutable: false });
    }
    if (!r.operations.includes("create")) errors.push(`${r.name}: operations must include "create".`);
    if (r.paginate && r.paginate.defaultLimit > r.paginate.maxLimit) errors.push(`${r.name}: paginate.defaultLimit is greater than maxLimit.`);
    if ((r.paginate || r.sort || r.filters.length) && !r.operations.includes("list")) errors.push(`${r.name}: filters, sort and paginate need the "list" operation.`);
    for (const q of r.filters) if (!fields.has(q)) errors.push(`${r.name}: filter "${q}" is not a field. Fields: ${[...fields.keys()].join(", ")}.`);
    if (r.sort && !fields.has(r.sort.field)) errors.push(`${r.name}: sort field "${r.sort.field}" is not a field.`);
    const actions = new Set<string>();
    for (const c of r.counters) {
      const f = fields.get(c.field);
      if (!f) errors.push(`${r.name}: counter "${c.action}" uses unknown field "${c.field}".`);
      else if (f.type !== "integer") errors.push(`${r.name}: counter "${c.action}" needs an integer field; "${c.field}" is ${f.type}.`);
      if (actions.has(c.action)) errors.push(`${r.name}: counter action "${c.action}" is declared twice.`);
      actions.add(c.action);
    }
  }
  return errors;
}
