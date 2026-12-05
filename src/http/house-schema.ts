// The house stack's spec as JSON Schema (draft-07), for a model filling in a spec with structured output:
// API_SPEC_JSON_SCHEMA plus what the house stack adds. Built from the declarations the house validators use, so the
// two cannot drift; the validators still check what a schema cannot say (which names exist, which states, which
// roles). src/http/spec.ts builds HOUSE_SPEC_JSON_SCHEMA with it, handing in the two declarations it owns
// (API_SPEC_JSON_SCHEMA, HOOK_NAMES), so this file needs nothing from spec.ts at run time and the import graph stays
// acyclic. house-schema.test.ts holds every shipped spec to it with ajv.
import { BUSINESS_JSON_SCHEMA } from "./business";
import { CURRENCIES } from "../model/formats";
import { PHASE2_TYPES } from "./validate-kinds";
import { DETAIL_IDS, HOME_IDS, KIT_IDS, LAYOUT_IDS, MOTION_LEVELS, THEME_IDS, VIEW_IDS } from "./ui-options";
import { MIGRATION_JSON_SCHEMA } from "../migrate/schema";
import { STORAGE_JSON_SCHEMA } from "./validate-storage";
import { CHECK_NAME, MAX_CHECK_STEPS, STEP_KEYS } from "./validate-checks";
import { FILTER_MATCHES } from "./filters";
import { ACTION_NAME } from "./validate-hooks";
import { MAX_LENGTH_LIMIT } from "./validate-limits";
import { FILES_SCHEMA } from "./validate-files";
import { TONES } from "./validate-presentation";
import { RULES_JSON_SCHEMA } from "./validate-rules";

// COMPARE_OPS is spec.ts's, handed in as a literal so this file never imports spec.ts at run time.
const COMPARE_OPS = ["lt", "lte", "gt", "gte", "ne"] as const;
/** A Lucide icon name; the validator (src/http/icons.ts) checks it is a real one. */
const ICON_SCHEMA = { type: "string", pattern: "^[a-z0-9]+(-[a-z0-9]+)*$" };

type SchemaObject = Record<string, unknown>;
const properties = (schema: unknown): SchemaObject => (schema as { properties: SchemaObject }).properties;
const items = (schema: unknown): unknown => (schema as { items: unknown }).items;

/** Each of STEP_KEYS' schema: action and description are required strings, extra the block's params. */
const STEP_PROPERTIES: Record<string, SchemaObject> = { action: { type: "string" }, description: { type: "string" }, extra: { type: "object" } };

/** A deep copy of `apiSchema` (API_SPEC_JSON_SCHEMA) with the house stack's additions; `apiSchema` is not changed. */
export function houseSpecJsonSchema(apiSchema: object, hookNames: readonly string[]): SchemaObject {
  const schema = structuredClone(apiSchema) as SchemaObject;
  const business = structuredClone(BUSINESS_JSON_SCHEMA);
  const top = properties(schema);
  const resource = properties(items(top.resources));
  const field = properties(items(resource.fields));
  const ref = properties(items(resource.refs));

  // The v2 schema's four types, and the house stack's seven (src/http/validate-kinds.ts checks what each takes).
  field.type = { enum: ["string", "number", "integer", "boolean", ...PHASE2_TYPES] };
  field.format = { enum: ["email", "date"] };
  field.currency = { enum: [...CURRENCIES] };
  field.minItems = { type: "integer", minimum: 0, maximum: 50 };
  field.maxItems = { type: "integer", minimum: 1, maximum: 50 };
  field.values = { type: "array", minItems: 1, maxItems: 50, items: { type: "string" } };
  field.exclusiveMin = { type: "number" };
  field.exclusiveMax = { type: "number" };
  field.minLength = { type: "integer", minimum: 0, maximum: MAX_LENGTH_LIMIT };
  field.maxLength = { type: "integer", minimum: 1, maximum: MAX_LENGTH_LIMIT };
  field.label = { type: "string", minLength: 1, maxLength: 60 };
  field.tones = { type: "object", additionalProperties: { enum: [...TONES] } };
  resource.title = { oneOf: [{ type: "string" }, { type: "array", minItems: 1, maxItems: 3, items: { type: "string" } }] };
  resource.compare = {
    type: "array",
    maxItems: 10,
    items: {
      type: "object",
      additionalProperties: false,
      required: ["left", "op", "right"],
      properties: { left: { type: "string" }, op: { enum: [...COMPARE_OPS] }, right: { type: "string" }, message: { type: "string", minLength: 1 } },
    },
  };
  resource.ui = {
    type: "object",
    additionalProperties: false,
    properties: { view: { enum: [...VIEW_IDS] }, detail: { enum: [...DETAIL_IDS] }, childTabs: { type: "boolean" }, icon: ICON_SCHEMA },
  };
  // Lists: a filter is a name (exact) or { field, match }; ?sort=, ?q= and many-to-many links.
  resource.filters = {
    type: "array",
    items: {
      oneOf: [
        { type: "string" },
        { type: "object", additionalProperties: false, required: ["field"], properties: { field: { type: "string" }, match: { enum: [...FILTER_MATCHES] } } },
      ],
    },
  };
  resource.sortable = { type: "array", minItems: 1, maxItems: 10, items: { type: "string" } };
  resource.search = { type: "object", additionalProperties: false, required: ["fields"], properties: { fields: { type: "array", minItems: 1, maxItems: 6, items: { type: "string" } } } };
  resource.links = {
    type: "array",
    maxItems: 5,
    items: {
      type: "object",
      additionalProperties: false,
      required: ["resource", "field"],
      properties: { resource: { type: "string" }, field: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" }, label: { type: "string", minLength: 1, maxLength: 60 } },
    },
  };
  resource.hooks = { type: "array", items: { enum: [...hookNames] } };
  resource.hookSets = { type: "array", maxItems: 50, items: { type: "string" } };
  resource.actions = {
    type: "array",
    items: {
      type: "object",
      additionalProperties: false,
      required: ["name"],
      properties: { name: { type: "string", pattern: ACTION_NAME.source }, label: { type: "string" }, icon: ICON_SCHEMA },
    },
  };
  // Attachments and CSV (src/http/validate-files.ts).
  field.type = { enum: [...((field.type as { enum: string[] }).enum), ...FILES_SCHEMA.fieldTypes] };
  Object.assign(field, FILES_SCHEMA.field);
  Object.assign(resource, FILES_SCHEMA.resource);
  Object.assign(field, structuredClone(RULES_JSON_SCHEMA.field));
  Object.assign(resource, structuredClone(RULES_JSON_SCHEMA.resource));
  Object.assign(field, business.field, MIGRATION_JSON_SCHEMA.field, STORAGE_JSON_SCHEMA.field);
  Object.assign(ref, business.ref);
  Object.assign(resource, business.resource, MIGRATION_JSON_SCHEMA.resource, STORAGE_JSON_SCHEMA.resource);
  Object.assign(ref, STORAGE_JSON_SCHEMA.ref);
  Object.assign(top, business.top);
  top.checks = {
    type: "array",
    items: {
      type: "object",
      additionalProperties: false,
      required: ["name", "description", "steps"],
      properties: {
        name: { type: "string", pattern: CHECK_NAME.source },
        description: { type: "string" },
        steps: {
          type: "array",
          minItems: 1,
          maxItems: MAX_CHECK_STEPS,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["action", "description"],
            properties: Object.fromEntries(STEP_KEYS.map((key) => [key, STEP_PROPERTIES[key]])),
          },
        },
      },
    },
  };
  top.ui = {
    type: "object",
    additionalProperties: false,
    properties: { kit: { enum: [...KIT_IDS] }, theme: { enum: [...THEME_IDS] }, motion: { enum: [...MOTION_LEVELS] }, layout: { enum: [...LAYOUT_IDS] }, home: { enum: [...HOME_IDS] } },
  };
  return schema;
}
