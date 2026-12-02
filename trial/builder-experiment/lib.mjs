// Shared by the three modes: the spec's JSON Schema, the prompt's reference part, and the validation the generator's
// build runs before it writes a file (shapeErrors, validateHouseSpec, buildApiModel, uiSpecErrors) called directly.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, "..", "..");
export const RUNS = process.env.BUILDER_EXP_RUNS || "/home/claude/builder-exp-runs";
export { MODELS } from "../phase4/claude.mjs";
const req = createRequire(import.meta.url);
const dist = (...p) => req(join(REPO, "dist", ...p));

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** Same as dist/backend/build.js shapeErrors (not exported there). */
function shapeErrors(value) {
  if (!isObject(value) || !Array.isArray(value.resources)) return [`The spec must be a JSON object with a "resources" array.`];
  const errors = [];
  value.resources.forEach((r, i) => {
    if (!isObject(r)) return errors.push(`resources[${i}] must be an object.`);
    for (const key of ["name", "path"]) if (typeof r[key] !== "string") errors.push(`resources[${i}].${key} must be a string.`);
    for (const key of ["fields", "refs", "operations", "filters", "counters"]) if (!Array.isArray(r[key])) errors.push(`resources[${i}].${key} must be an array.`);
    for (const key of ["hooks", "actions"]) if (r[key] !== undefined && !Array.isArray(r[key])) errors.push(`resources[${i}].${key} must be an array when present.`);
    return undefined;
  });
  return errors;
}

/** The messages the generator's build prints (exit 2) for a spec, without rendering or writing anything. */
export function validateSpec(spec) {
  try {
    const errors = shapeErrors(spec);
    if (errors.length) return errors;
    errors.push(...dist("http", "spec.js").validateHouseSpec(spec));
    if (errors.length) return errors;
    const model = dist("http", "generate.js").buildApiModel(spec);
    return dist("web", "render.js").uiSpecErrors(model); // build.js runs this when --ui is given, as the trial does
  } catch (e) {
    return [e instanceof Error ? e.message : String(e)];
  }
}

/** run-seeded's specSchema() without the stepper `checks` section. */
export function specSchema() {
  const mod = dist("http", "spec.js");
  const schema = JSON.parse(JSON.stringify(mod.API_SPEC_JSON_SCHEMA));
  const item = schema.properties.resources.items;
  const field = item.properties.fields.items;
  field.properties.format = { enum: ["email", "date"] };
  field.properties.values = { type: "array", minItems: 1, maxItems: 50, items: { type: "string" } };
  item.properties.hooks = { type: "array", items: { enum: [...mod.HOOK_NAMES] } };
  item.properties.actions = {
    type: "array",
    items: { type: "object", additionalProperties: false, required: ["name"], properties: { name: { type: "string", pattern: "^[a-z][a-z0-9-]*$" }, label: { type: "string" } } },
  };
  const rules = dist("http", "business.js").BUSINESS_JSON_SCHEMA;
  Object.assign(field.properties, rules.field);
  Object.assign(item.properties.refs.items.properties, rules.ref);
  Object.assign(item.properties, rules.resource);
  Object.assign(schema.properties, rules.top);
  return schema;
}

export function specTypes() {
  const src = readFileSync(join(REPO, "src", "http", "spec.ts"), "utf8");
  const start = src.indexOf("export type FieldType");
  const end = src.indexOf("const fieldSchema");
  return src.slice(start, end).trim();
}

const read = (...p) => readFileSync(join(REPO, ...p), "utf8").trim();

/** The part of the prompt both modes share: what the generator is, the spec types and the business-rules document. */
export function context() {
  return `You configure a code generator. You fill in one house-stack ApiSpec, and the generator writes the whole app from it: the Express + zod + drizzle server on PGlite with its migrations and tests, and the React UI with its pages. You never write the app's code. The one exception: a resource that declares \`hooks\` or \`actions\` gets a file \`src/server/<name>.custom.ts\`, and a transition with \`effect: true\` or a job with \`custom: true\` gets a function in a custom file; those are written later by someone else, so you only declare them in the spec (you do not write them now).

A rule the request asks for that the spec cannot express (its fields, refs, operations, filters, counters, state machines, computed fields, aggregates, permissions, jobs and webhooks) belongs in a hook or an action. Do not leave such a rule out. Declare the hook or action, and prefer the spec's own features whenever one covers the rule.

The ApiSpec format (TypeScript, from the generator's source):
\`\`\`ts
${specTypes()}
\`\`\`

${process.env.BUILDER_EXP_NODOC ? "" : `How the business rules work (state machines, computed fields, aggregates, permissions, jobs, webhooks):\n\n${read("docs", "business-rules.md")}`}`;
}

export const readRequest = (name) => readFileSync(join(HERE, "requests", `${name}.md`), "utf8").trim();
