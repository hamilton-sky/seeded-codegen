// renderOpenApi(model): an OpenAPI 3.1 document for a generated app, from the same ApiModel the renderers read. It is
// useful on its own (docs, client generators) and it is the round-trip fixture for adopt: a document our own apps
// answer to, read back by adoptOpenApi.
//
// Where OpenAPI has no word for what the spec says, an `x-` key carries it so adopt can read it back exactly. A
// third-party document has none of them, and adopt falls back to guessing from names (and says so in its report):
//   x-unique, x-immutable   on a property          x-on-delete      on a ref property
//   x-kind (+ x-currency, x-min-items, x-max-items, x-accept, x-max-bytes), x-label   on a property: a house field type
//   x-computed (formula)    on a property          x-ref            on a ref property: the parent's resource name
//   x-transition { field, from, to }, x-counter, x-label   on POST /x/{id}/<name>          x-default-sort   on the list operation
import type { ApiModel, ModelField, ModelResource } from "../model/api-model";

type Obj = Record<string, unknown>;

/** The OpenAPI type of a field: the house kinds are strings and numbers on the wire (tags an array of strings). */
const KIND_TYPE: Record<string, string> = { datetime: "string", text: "string", url: "string", phone: "string", file: "string", image: "string", money: "number", percent: "number", tags: "array" };
const typeOf = (f: ModelField): string => KIND_TYPE[f.type] ?? (f.type === "string" ? "string" : f.type);

function property(f: ModelField, r: ModelResource): Obj {
  const p: Obj = { type: typeOf(f) };
  const nullable = !f.required && f.default === undefined && !f.server;
  if (nullable) p.type = [typeOf(f), "null"];
  if (f.format) p.format = f.format;
  if (KIND_TYPE[f.type]) p["x-kind"] = f.type;
  if (f.type === "tags") p.items = { type: "string" };
  if (f.type === "datetime") p.format = "date-time";
  if (f.currency !== undefined) p["x-currency"] = f.currency;
  if (f.minItems !== undefined) p["x-min-items"] = f.minItems;
  if (f.maxItems !== undefined) p["x-max-items"] = f.maxItems;
  if (f.accept !== undefined) p["x-accept"] = f.accept;
  if (f.maxBytes !== undefined) p["x-max-bytes"] = f.maxBytes;
  if (f.label !== undefined) p["x-label"] = f.label;
  if (f.exclusiveMin !== undefined) p.exclusiveMinimum = f.exclusiveMin;
  if (f.exclusiveMax !== undefined) p.exclusiveMaximum = f.exclusiveMax;
  if (f.minLength !== undefined) p.minLength = f.minLength;
  if (f.maxLength !== undefined) p.maxLength = f.maxLength;
  if (f.values) p.enum = nullable ? [...f.values, null] : [...f.values];
  if (f.min !== undefined) p.minimum = f.min;
  if (f.max !== undefined) p.maximum = f.max;
  if (f.default !== undefined) p.default = f.default;
  if (f.unique) p["x-unique"] = true;
  if (f.immutable) p["x-immutable"] = true;
  if (f.server) p.readOnly = true;
  if (f.readOnly) p.readOnly = true;
  if (f.formula) {
    const src = r.computed?.find((c) => c.name === f.name);
    if (src) p["x-computed"] = src.formula;
  }
  if (f.isRef) {
    p["x-on-delete"] = f.isRef.onDelete;
    p["x-ref"] = f.isRef.resource;
  }
  return p;
}

function schemaOf(r: ModelResource): Obj {
  const properties: Obj = {
    id: { type: "string", readOnly: true },
    createdAt: { type: "string", format: "date-time", readOnly: true },
  };
  for (const f of [...r.allFields, ...r.serverFields]) properties[f.name] = property(f, r);
  const required = r.allFields.filter((f) => f.required).map((f) => f.name);
  return { type: "object", properties, ...(required.length ? { required } : {}) };
}

const ref = (name: string): Obj => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Obj): Obj => ({ "application/json": { schema } });
const idParam: Obj = { name: "id", in: "path", required: true, schema: { type: "string" } };
const ok = (description: string, schema?: Obj): Obj => (schema ? { description, content: json(schema) } : { description });

export function renderOpenApi(model: ApiModel, opts: { title?: string; version?: string } = {}): Obj {
  const paths: Obj = {};
  const schemas: Obj = {};
  for (const r of model.resources) {
    schemas[r.name] = schemaOf(r);
    // Only the exact-match filters are query parameters named for a field; ranges, "any of", contains, search and links are not adopted.
    const listParams: Obj[] = r.filterSpecs
      .filter((x) => x.match === "exact" && !x.link)
      .map((x) => {
        const f = [...r.allFields, ...r.serverFields].find((y) => y.name === x.field)!;
        return { name: x.field, in: "query", required: false, schema: { type: typeOf(f) } };
      });
    if (r.paginate) {
      listParams.push({ name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: r.paginate.maxLimit, default: r.paginate.defaultLimit } });
      listParams.push({ name: "offset", in: "query", schema: { type: "integer", minimum: 0, default: 0 } });
    }
    const listSchema: Obj = r.paginate
      ? { type: "object", properties: { items: { type: "array", items: ref(r.name) }, total: { type: "integer" } }, required: ["items", "total"] }
      : { type: "array", items: ref(r.name) };
    const collection: Obj = {};
    if (r.operations.includes("list"))
      collection.get = { operationId: `list${r.name}`, parameters: listParams, ...(r.sort ? { "x-default-sort": r.sort } : {}), responses: { "200": ok("The rows", listSchema) } };
    if (r.operations.includes("create"))
      collection.post = { operationId: `create${r.name}`, requestBody: { required: true, content: json(ref(r.name)) }, responses: { "201": ok("Created", ref(r.name)), "400": ok("Invalid") } };
    if (Object.keys(collection).length) paths[`/${r.path}`] = collection;

    const item: Obj = {};
    const body = { required: true, content: json(ref(r.name)) };
    if (r.operations.includes("get")) item.get = { operationId: `get${r.name}`, responses: { "200": ok("The row", ref(r.name)), "404": ok("Not found") } };
    if (r.operations.includes("replace")) item.put = { operationId: `replace${r.name}`, requestBody: body, responses: { "200": ok("The row", ref(r.name)), "400": ok("Invalid"), "404": ok("Not found") } };
    if (r.operations.includes("update")) item.patch = { operationId: `update${r.name}`, requestBody: body, responses: { "200": ok("The row", ref(r.name)), "400": ok("Invalid"), "404": ok("Not found") } };
    if (r.operations.includes("delete")) item.delete = { operationId: `delete${r.name}`, responses: { "204": ok("Deleted"), "404": ok("Not found"), "409": ok("Still has children") } };
    if (Object.keys(item).length) paths[`/${r.path}/{id}`] = { parameters: [idParam], ...item };

    for (const t of r.sm?.transitions ?? [])
      paths[`/${r.path}/{id}/${t.name}`] = {
        parameters: [idParam],
        post: { operationId: `${t.name}${r.name}`, summary: t.label ?? t.name, ...(t.label ? { "x-label": t.label } : {}), "x-transition": { field: r.sm!.field, from: t.from, to: t.to }, responses: { "200": ok("The moved row", ref(r.name)), "404": ok("Not found"), "409": ok("Not allowed from this state") } },
      };
    for (const a of r.actions ?? [])
      paths[`/${r.path}/{id}/${a.name}`] = { parameters: [idParam], post: { operationId: `${a.name}${r.name}`, summary: a.label ?? a.name, ...(a.label ? { "x-label": a.label } : {}), responses: { "200": ok("The row", ref(r.name)), "404": ok("Not found") } } };
    for (const c of r.counters)
      paths[`/${r.path}/{id}/${c.action}`] = {
        parameters: [idParam],
        post: {
          operationId: `${c.action}${r.name}`,
          "x-counter": { field: c.field, input: c.input, ...(c.floor !== undefined ? { floor: c.floor } : {}), ...(c.ceiling !== undefined ? { ceiling: c.ceiling } : {}) },
          requestBody: { required: true, content: json({ type: "object", properties: { [c.input]: { type: "integer" } }, required: [c.input] }) },
          responses: { "200": ok("The row", ref(r.name)), "404": ok("Not found"), "409": ok("Out of range") },
        },
      };
    for (const child of r.children.filter((c) => c.ref.nestedList)) {
      const cr = model.resources.find((x) => x.name === child.child)!;
      paths[`/${r.path}/{id}/${cr.path}`] = { parameters: [idParam], get: { operationId: `list${cr.name}Of${r.name}`, responses: { "200": ok("The child rows", { type: "array", items: ref(cr.name) }), "404": ok("Not found") } } };
    }
  }
  const doc: Obj = { openapi: "3.1.0", info: { title: opts.title ?? "Generated API", version: opts.version ?? "1.0.0" }, paths, components: { schemas } };
  if (model.auth) {
    (doc.components as Obj).securitySchemes = { userHeader: { type: "apiKey", in: "header", name: "x-user-id" } };
    doc.security = [{ userHeader: [] }];
  }
  return doc;
}
