// OpenAPI 3.0 / 3.1 (JSON or YAML) to a house spec. @apidevtools/swagger-parser validates the document and resolves its
// $refs; this file reads the resolved document. What a document cannot say (which resources are really a state machine,
// what happens on delete) is guessed from names and listed in the report; our own renderOpenApi adds `x-` hints that
// make the guess exact for a round trip (see render-openapi.ts).
import SwaggerParser = require("@apidevtools/swagger-parser");
import { finish } from "./emit";
import { camel, FIELD_RE, kebabPath, PATH_RE, pascal, resourceName, singular } from "./names";
import type { AdoptResult, Draft, DraftField, DraftRef, DraftResource, ReportEntry } from "./types";
import { parseFormula } from "../http/business";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** The order src/http/spec.ts lists the operations in. */
const OPERATION_ORDER: DraftResource["operations"] = ["create", "list", "get", "replace", "update", "delete"];
const METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as const;
const STATE_FIELDS = ["status", "state"];
const PAGING_OTHER = new Set(["page", "pageSize", "page_size", "per_page", "perPage", "cursor", "after", "before", "next", "pageToken", "page_token", "size"]);
const SORT_PARAMS = new Set(["sort", "sortBy", "sort_by", "order", "orderBy", "order_by"]);
const SEARCH_PARAMS = new Set(["q", "query", "search"]);

export type OpenApiInput = string | Obj;

/** Reads, validates and resolves the document. A document that is not valid OpenAPI 3 is an Error with the parser's message. */
export async function loadOpenApi(input: OpenApiInput): Promise<Obj> {
  const api: any = typeof input === "string" ? input : structuredClone(input);
  const options: any = { dereference: { circular: "ignore" } };
  const doc = (await SwaggerParser.validate(api, options)) as unknown as Obj;
  if (typeof doc.openapi !== "string" || !doc.openapi.startsWith("3.")) throw new Error(`Only OpenAPI 3.0 and 3.1 are read; this document is ${doc.swagger ? `Swagger ${doc.swagger}` : "not OpenAPI 3"}. Convert it first.`);
  return doc;
}

export async function adoptOpenApi(input: OpenApiInput, source = typeof input === "string" ? input : "openapi"): Promise<AdoptResult> {
  const doc = await loadOpenApi(input);
  return finish(draftFromOpenApi(doc), { source });
}

// ---------- paths ----------

type Route = { method: string; path: string[]; op: Obj; pathItem: Obj };

function basePrefix(doc: Obj): string[] {
  const url = Array.isArray(doc.servers) && typeof doc.servers[0]?.url === "string" ? doc.servers[0].url : "";
  let p = url;
  try {
    p = new URL(url, "http://x").pathname;
  } catch {
    /* a relative or templated URL: use as written */
  }
  return p.split("/").filter(Boolean);
}

const isParam = (seg: string): boolean => /^\{.+\}$/.test(seg);

/** The strictest list of required property names and properties of an object schema, allOf flattened. */
function objectOf(schema: Obj | undefined, notes: string[] = []): { props: Obj; required: Set<string> } | null {
  if (!isObj(schema)) return null;
  const props: Obj = {};
  const required = new Set<string>();
  const merge = (s: Obj): void => {
    for (const part of Array.isArray(s.allOf) ? s.allOf : []) if (isObj(part)) merge(part);
    if (isObj(s.properties)) Object.assign(props, s.properties);
    if (Array.isArray(s.required)) for (const r of s.required) required.add(String(r));
    if (s.oneOf || s.anyOf) notes.push(s.oneOf ? "oneOf" : "anyOf");
  };
  merge(schema);
  return Object.keys(props).length || schema.type === "object" ? { props, required } : null;
}

const jsonSchema = (content: unknown): Obj | undefined => {
  if (!isObj(content)) return undefined;
  const hit = content["application/json"] ?? Object.entries(content).find(([k]) => /json/.test(k))?.[1];
  return isObj(hit) && isObj(hit.schema) ? hit.schema : undefined;
};
const successResponse = (op: Obj): Obj | undefined => {
  const r = op.responses;
  if (!isObj(r)) return undefined;
  const code = Object.keys(r).find((c) => /^2\d\d$/.test(c)) ?? (r.default ? "default" : undefined);
  return code && isObj(r[code]) ? r[code] : undefined;
};
const successSchema = (op: Obj): Obj | undefined => jsonSchema(successResponse(op)?.content);
const requestSchema = (op: Obj): Obj | undefined => jsonSchema(op.requestBody?.content);

// ---------- the mapping ----------

type Found = {
  seg: string;
  collection: Map<string, Route>; // method -> route
  item: Map<string, Route>;
  actions: { verb: string; route: Route }[];
  nested: { child: string; route: Route }[];
};

export function draftFromOpenApi(doc: Obj): Draft {
  const report: ReportEntry[] = [];
  const add = (level: ReportEntry["level"], where: string, message: string): void => void report.push({ level, where, message });

  const prefix = basePrefix(doc);
  const componentNames = new Map<object, string>();
  if (isObj(doc.components?.schemas)) for (const [n, s] of Object.entries(doc.components.schemas)) if (isObj(s)) componentNames.set(s, n);

  // 1. Routes, grouped by the first path segment.
  const found = new Map<string, Found>();
  const get = (seg: string): Found => {
    let f = found.get(seg);
    if (!f) found.set(seg, (f = { seg, collection: new Map(), item: new Map(), actions: [], nested: [] }));
    return f;
  };
  const unrouted: string[] = [];
  const strip = (segs: string[]): string[] => {
    let s = segs;
    if (prefix.length && prefix.every((p, i) => s[i] === p)) s = s.slice(prefix.length);
    while (s.length > 1 && /^(api|v\d+(\.\d+)?)$/i.test(s[0]!)) s = s.slice(1);
    return s;
  };
  const operationsOf = (item: Obj): Route[] =>
    METHODS.filter((m) => isObj(item[m])).map((m) => ({ method: m, path: [], op: item[m], pathItem: item }));
  for (const [rawPath, item] of Object.entries(isObj(doc.paths) ? doc.paths : {})) {
    if (!isObj(item)) continue;
    const segs = strip(rawPath.split("/").filter(Boolean));
    for (const r of operationsOf(item)) {
      r.path = segs;
      const label = `${r.method.toUpperCase()} ${rawPath}`;
      if (segs.length === 0 || isParam(segs[0]!) ) unrouted.push(label);
      else if (segs.length === 1) get(segs[0]!).collection.set(r.method, r);
      else if (segs.length === 2 && isParam(segs[1]!)) get(segs[0]!).item.set(r.method, r);
      else if (segs.length === 3 && isParam(segs[1]!) && !isParam(segs[2]!)) {
        if (r.method === "get") get(segs[0]!).nested.push({ child: segs[2]!, route: r });
        else if (r.method === "post") get(segs[0]!).actions.push({ verb: segs[2]!, route: r });
        else unrouted.push(label);
      } else unrouted.push(label);
    }
  }
  for (const label of unrouted) add("unmapped", label, "Not a collection, an item, a nested list or an action of one resource; the route is not adopted.");

  // 2. Resources: a segment with a collection or an item route.
  type Built = { found: Found; res: DraftResource; props: Obj; required: Set<string>; schema?: Obj; routeId?: Obj };
  const built = new Map<string, Built>();
  const names = new Map<string, string>();
  for (const f of found.values()) {
    if (f.collection.size === 0 && f.item.size === 0) {
      for (const a of f.actions) add("unmapped", `${a.route.method.toUpperCase()} /${f.seg}/{id}/${a.verb}`, `/${f.seg} has no collection or item route, so it is not a resource; the route is not adopted.`);
      continue;
    }
    const path = kebabPath(f.seg);
    if (!PATH_RE.test(path)) {
      add("refused", `/${f.seg}`, `The path segment ${JSON.stringify(f.seg)} does not make a spec path (lowercase letters, digits and dashes, starting with a letter).`);
      continue;
    }
    // The resource schema: GET item, else POST body, else POST response, else the list's items.
    const listSchema = (() => {
      const s = successSchema(f.collection.get("get")?.op ?? {});
      if (!s) return undefined;
      if (s.type === "array" || s.items) return s.items;
      if (isObj(s.properties?.items) && (s.properties.items.type === "array" || s.properties.items.items)) return s.properties.items.items;
      if (isObj(s.properties?.data) && s.properties.data.items) return s.properties.data.items;
      return undefined;
    })();
    const schema =
      successSchema(f.item.get("get")?.op ?? {}) ??
      requestSchema(f.collection.get("post")?.op ?? {}) ??
      successSchema(f.collection.get("post")?.op ?? {}) ??
      listSchema ??
      requestSchema(f.item.get("put")?.op ?? {});
    if (!schema && f.item.size === 0 && !f.collection.has("post")) {
      add("unmapped", `/${f.seg}`, "No object schema, no item route and no POST: not a resource of this API, so it is not adopted.");
      continue;
    }
    const fromComponent = schema ? componentNames.get(schema) : undefined;
    let name = fromComponent && /^[A-Z][A-Za-z0-9]*$/.test(fromComponent) ? fromComponent : resourceName(f.seg);
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) name = pascal(name) || "Resource";
    if (names.has(name)) {
      add("refused", `/${f.seg}`, `Its resource name ${name} is already taken by /${names.get(name)}; rename one of them first.`);
      continue;
    }
    names.set(name, f.seg);
    const where = `/${f.seg}`;
    const notes: string[] = [];
    // Properties of the response and the request body, merged: the response has id and the read-only ones, the request the writable ones.
    const merged = { props: {} as Obj, required: new Set<string>() };
    const bodies = [schema, requestSchema(f.collection.get("post")?.op ?? {}), requestSchema(f.item.get("put")?.op ?? {})];
    for (const b of bodies) {
      const o = objectOf(b, notes);
      if (!o) continue;
      for (const [k, v] of Object.entries(o.props)) if (!(k in merged.props)) merged.props[k] = v;
    }
    // required: from the request body when there is one (what a client must send), else from the resource schema.
    const reqObj = objectOf(requestSchema(f.collection.get("post")?.op ?? {}));
    const reqRequired = reqObj?.required ?? objectOf(schema)?.required ?? new Set<string>();
    merged.required = reqRequired;
    for (const n of new Set(notes)) add("unmapped", where, `The resource schema uses ${n}; only its common properties are read.`);
    if (Object.keys(merged.props).length === 0) add("guess", where, "No object schema was found for this resource's bodies; it has no fields.");
    built.set(f.seg, {
      found: f,
      res: { name, path, fields: [], refs: [], operations: [], filters: [], counters: [] },
      props: merged.props,
      required: merged.required,
      schema,
    });
    add("mapped", where, `Resource ${name} at /${path}${fromComponent ? ` (schema ${fromComponent})` : ""}.`);
  }

  const bySeg = (seg: string): Built | undefined => built.get(seg) ?? [...built.values()].find((b) => kebabPath(seg) === b.res.path);
  const byName = new Map([...built.values()].map((b) => [b.res.name, b]));

  // 3. Operations, fields, refs, filters, actions: one resource at a time.
  for (const b of built.values()) {
    const { found: f, res } = b;
    const where = `/${f.seg}`;
    const ops = new Set<string>();
    const col = f.collection;
    const item = f.item;
    if (col.has("get")) ops.add("list");
    if (col.has("post")) ops.add("create");
    if (item.has("get")) ops.add("get");
    if (item.has("put")) ops.add("replace");
    if (item.has("patch")) ops.add("update");
    if (item.has("delete")) ops.add("delete");
    for (const r of [...col.values(), ...item.values()]) if (["head", "options", "trace"].includes(r.method)) add("unmapped", `${r.method.toUpperCase()} ${where}`, `${r.method.toUpperCase()} is not a spec operation; the route is not adopted.`);
    if (!ops.has("create")) {
      add("guess", where, "The API has no POST on the collection, and a spec resource must allow create: it is added. Take it out again (and keep the generated router's create out of the build) if the API is read-only.");
      ops.add("create");
    }
    res.operations = OPERATION_ORDER.filter((o) => ops.has(o));

    // The id.
    const idParamSchema = (() => {
      const r = [...item.values()][0];
      if (!r) return undefined;
      const params = [...(Array.isArray(r.pathItem.parameters) ? r.pathItem.parameters : []), ...(Array.isArray(r.op.parameters) ? r.op.parameters : [])];
      return params.find((p: Obj) => p.in === "path")?.schema as Obj | undefined;
    })();
    const idProp = b.props.id as Obj | undefined;
    const idSchema = idProp ?? idParamSchema;
    const idType = idSchema?.type === "integer" ? "integer" : idSchema?.format === "uuid" ? "uuid" : "text";
    if (idType !== "text") {
      res.id = { type: idType };
      add("guess", where, `The id is ${idType === "integer" ? "an integer" : "a uuid"} in the document: the generated app keeps it ${idType === "integer" ? "in an integer column" : "in a uuid column"} (Resource.id), and its API answers it as a string ("${idType === "integer" ? "42" : "9b2d..."}"), so a client that reads a number must change.`);
    }

    // Fields.
    const taken = new Set<string>();
    const refCandidates: { prop: string; target: Built; nestedConfirmed: boolean }[] = [];
    const nestedParents = [...built.values()].filter((p) => p.found.nested.some((n) => bySeg(n.child) === b));
    for (const [prop, raw] of Object.entries(b.props)) {
      const at = `${res.name}.${prop}`;
      if (prop === "id") continue;
      if (/^(createdAt|created_at)$/.test(prop)) {
        add("mapped", at, "Becomes the generated createdAt column.");
        continue;
      }
      if (/^(updatedAt|updated_at|modifiedAt|modified_at)$/.test(prop)) {
        add("unmapped", at, "The generator has no updated-at column; the property is not adopted.");
        continue;
      }
      const hinted = isObj(raw) && typeof raw["x-ref"] === "string" ? byName.get(raw["x-ref"]) : undefined;
      const m = /^(.+?)(Id|_id)$/.exec(prop);
      let target = hinted ?? (m ? [...built.values()].find((x) => x !== b && (camel(x.res.name) === camel(m[1]!) || camel(singular(x.found.seg)) === camel(m[1]!))) : undefined);
      if (target === b) {
        add("unmapped", at, "A reference to its own resource: a spec resource cannot refer to itself, so the property stays a plain field.");
        target = undefined;
      }
      if (target && isObj(raw) && (raw.type === "string" || raw.type === "integer" || (Array.isArray(raw.type) && raw.type.some((t: string) => t === "string" || t === "integer")))) {
        refCandidates.push({ prop, target, nestedConfirmed: nestedParents.includes(target) });
        continue;
      }
      if (isObj(raw) && typeof raw["x-computed"] === "string" && (raw.type === "number" || raw.type === "integer") && typeof parseFormula(raw["x-computed"]) !== "string" && FIELD_RE.test(prop)) {
        const money = raw["x-kind"] === "money";
        (res.computed ??= []).push({ name: prop, type: money ? "money" : raw.type, formula: raw["x-computed"], ...(money && typeof raw["x-currency"] === "string" ? { currency: raw["x-currency"] } : {}) });
        taken.add(prop);
        add("mapped", at, `Computed field: ${raw["x-computed"]}.`);
        continue;
      }
      const field = fieldOf(prop, raw, b.required.has(prop), at, add);
      if (!field) continue;
      if (taken.has(field.name)) {
        add("unmapped", at, `Its field name ${field.name} clashes with another property; not adopted.`);
        continue;
      }
      taken.add(field.name);
      res.fields.push(field);
    }
    // Refs, from properties named for a parent or from a nested list route.
    for (const c of refCandidates) {
      const name = c.prop.replace(/_id$/, "Id");
      const ref: DraftRef = { resource: c.target.res.name, field: FIELD_RE.test(name) ? name : camel(c.prop), onDelete: onDeleteHint(b.props[c.prop]) ?? "restrict" };
      if (c.nestedConfirmed) ref.nestedList = true;
      res.refs.push(ref);
      taken.add(ref.field);
      add(c.nestedConfirmed ? "mapped" : "guess", `${res.name}.${c.prop}`, `Ref to ${c.target.res.name}${c.nestedConfirmed ? " (the nested list route confirms it)" : ", from the property's name"}; onDelete ${ref.onDelete}${onDeleteHint(b.props[c.prop]) ? "" : " is assumed, OpenAPI does not say"}.`);
      if (!b.required.has(c.prop)) add("guess", `${res.name}.${c.prop}`, "Not required in the document; a spec ref is always required.");
    }
    for (const p of nestedParents) {
      if (res.refs.some((r) => r.resource === p.res.name)) continue;
      const field = `${camel(p.res.name)}Id`;
      res.refs.push({ resource: p.res.name, field, onDelete: "restrict", nestedList: true });
      add("guess", `${res.name}.${field}`, `The nested route /${p.found.seg}/{id}/${f.seg} implies a parent, but ${res.name} has no property for it: ref ${field} is added.`);
    }

    // State machine and actions.
    applyActions(b, f, res, built, add);

    // Query parameters of the list.
    applyList(b, col.get("get"), res, add);
  }

  // 4. Nested routes whose child is not a resource.
  for (const b of built.values())
    for (const n of b.found.nested)
      if (!bySeg(n.child)) add("unmapped", `GET /${b.found.seg}/{id}/${n.child}`, `${n.child} is not a resource of this API, so the nested list is not adopted.`);

  // 5. Auth.
  const schemes = isObj(doc.components?.securitySchemes) ? Object.entries(doc.components.securitySchemes) : [];
  let auth: Draft["auth"];
  for (const [n, s] of schemes) {
    if (!isObj(s)) continue;
    const bearer = s.type === "http" && /^(bearer|basic)$/i.test(String(s.scheme));
    const apiKey = s.type === "apiKey";
    if ((bearer || apiKey) && !auth) {
      auth = { roles: [], custom: true };
      add("guess", `securitySchemes.${n}`, `${bearer ? `${s.scheme} auth` : `an API key in the ${s.in}`} becomes the spec's auth with custom identify(): src/server/auth.custom.ts is yours to write, and the roles and who may do what are not in the document.`);
    } else add("unmapped", `securitySchemes.${n}`, `${s.type} security is not adopted.`);
  }
  for (const k of ["webhooks"]) if (isObj(doc[k]) && Object.keys(doc[k]).length) add("unmapped", k, "Webhooks in the document are not adopted.");
  const resources = [...built.values()].map((b) => b.res);
  // Ref targets can be listed after their children; the model orders them, but a self-ref is refused by validateApiSpec.
  return { resources, ...(auth ? { auth } : {}), report };
}

function onDeleteHint(prop: unknown): "restrict" | "cascade" | undefined {
  const v = isObj(prop) ? prop["x-on-delete"] : undefined;
  return v === "cascade" || v === "restrict" ? v : undefined;
}

// ---------- one property ----------

function fieldOf(prop: string, raw: unknown, required: boolean, at: string, add: (l: ReportEntry["level"], w: string, m: string) => void): DraftField | null {
  if (!isObj(raw)) {
    add("unmapped", at, "The property has no schema; not adopted.");
    return null;
  }
  let name = /^[a-z][A-Za-z0-9]*$/.test(prop) ? prop : camel(prop);
  if (!FIELD_RE.test(name) || name === "id" || name === "createdAt") {
    add("unmapped", at, `Its field name ${JSON.stringify(name)} is reserved or not a spec name; not adopted.`);
    return null;
  }
  const merged: Obj = { ...raw };
  if (Array.isArray(raw.allOf) && raw.allOf.length === 1 && isObj(raw.allOf[0])) Object.assign(merged, raw.allOf[0], raw);
  let types: string[] = Array.isArray(merged.type) ? merged.type.map(String) : merged.type ? [String(merged.type)] : [];
  let nullable = merged.nullable === true;
  if (types.includes("null")) {
    nullable = true;
    types = types.filter((t) => t !== "null");
  }
  if (Array.isArray(merged.enum) && merged.enum.includes(null)) nullable = true;
  // Our own renderOpenApi names the house kinds (money, tags, file...) in `x-kind`; a third-party document has none.
  const kind = typeof merged["x-kind"] === "string" && HOUSE_KINDS.has(merged["x-kind"]) ? (merged["x-kind"] as DraftField["type"]) : undefined;
  if (kind === "tags" && types[0] === "array") types = ["string"];
  const reason = ((): string | undefined => {
    if (merged.oneOf || merged.anyOf) return "oneOf/anyOf";
    if (types.length !== 1) return types.length ? `type ${types.join("|")}` : "no type";
    if (types[0] === "object") return "a nested object";
    if (types[0] === "array") return "an array";
    if (types[0] === "string" && (merged.format === "binary" || merged.format === "byte")) return "a file or binary value";
    return undefined;
  })();
  if (reason) {
    add("unmapped", at, `${reason} has no spec field type; the property is not adopted.${required ? " It is required by the API, so creates through the generated app will lack it." : ""}`);
    return null;
  }
  const t = types[0]!;
  const f: DraftField = { name, type: t === "integer" ? "integer" : t === "number" ? "number" : t === "boolean" ? "boolean" : "string" };
  if (!["string", "integer", "number", "boolean"].includes(t)) {
    add("unmapped", at, `Type ${t} has no spec field type; not adopted.`);
    return null;
  }
  if (t === "string") {
    const fmt = merged.format;
    if (fmt === "email") f.format = "email";
    else if (fmt === "date") f.format = "date";
    else if (fmt === "date-time") {
      f.format = "date-time";
      add("guess", at, "date-time is read as a string; the format is held back until the spec has it.");
    } else if (fmt === "uuid") {
      f.format = "uuid";
      add("guess", at, "uuid is read as a string; the format is held back until the spec has it.");
    } else if (typeof fmt === "string") add("info", at, `format ${fmt} is not carried; the field is a plain string.`);
    if (Array.isArray(merged.enum)) {
      const vals = merged.enum.filter((v: unknown) => v !== null);
      if (vals.every((v: unknown) => typeof v === "string") && vals.length > 0 && !f.format) f.values = vals as string[];
      else add("unmapped", at, "enum values that are not all strings (or on a formatted string) are not adopted.");
    }
    if (typeof merged.maxLength === "number") f.maxLength = merged.maxLength;
    if (typeof merged.minLength === "number") f.minLength = merged.minLength;
    if (typeof merged.pattern === "string") add("unmapped", at, `pattern ${merged.pattern} is not in the spec; the API keeps enforcing it.`);
  } else if (t === "integer" || t === "number") {
    if (Array.isArray(merged.enum)) add("unmapped", at, "A numeric enum is not adopted (spec values are strings).");
    if (typeof merged.minimum === "number") f.min = merged.minimum;
    if (typeof merged.maximum === "number") f.max = merged.maximum;
    // 3.0: exclusiveMinimum: true next to minimum. 3.1: exclusiveMinimum: <number>.
    const exMin = merged.exclusiveMinimum === true ? merged.minimum : typeof merged.exclusiveMinimum === "number" ? merged.exclusiveMinimum : undefined;
    const exMax = merged.exclusiveMaximum === true ? merged.maximum : typeof merged.exclusiveMaximum === "number" ? merged.exclusiveMaximum : undefined;
    if (merged.exclusiveMinimum === true) delete f.min;
    if (merged.exclusiveMaximum === true) delete f.max;
    if (exMin !== undefined) {
      if (t === "integer" && Number.isInteger(exMin)) f.min = Math.max(f.min ?? -Infinity, exMin + 1);
      else f.exclusiveMin = exMin;
    }
    if (exMax !== undefined) {
      if (t === "integer" && Number.isInteger(exMax)) f.max = Math.min(f.max ?? Infinity, exMax - 1);
      else f.exclusiveMax = exMax;
    }
    if (merged.multipleOf !== undefined) add("unmapped", at, `multipleOf ${merged.multipleOf} is not in the spec; the API keeps enforcing it.`);
  }
  if (merged.default !== undefined && merged.default !== null) {
    const d = merged.default;
    const ok = f.type === "string" ? typeof d === "string" : f.type === "boolean" ? typeof d === "boolean" : typeof d === "number" && (f.type !== "integer" || Number.isInteger(d));
    if (ok && !(f.values && typeof d === "string" && !f.values.includes(d))) f.default = d;
    else add("unmapped", at, `default ${JSON.stringify(d)} does not fit the field; not adopted.`);
  }
  if (merged.readOnly === true) {
    if (f.default !== undefined) f.readOnly = true;
    else {
      f.optional = true;
      add("guess", at, "readOnly (set by the server): the spec's readOnly needs a default, so the field is mapped as optional.");
    }
  }
  if (f.default === undefined && !f.optional && (!required || nullable)) {
    f.optional = true;
    if (nullable && required) add("info", at, "Required but nullable: read as optional.");
  }
  if (merged["x-unique"] === true) {
    if (f.optional) add("unmapped", at, "x-unique on an optional field: a spec unique field cannot be optional; not adopted.");
    else f.unique = true;
  }
  if (merged["x-immutable"] === true) f.immutable = true;
  if (kind) {
    f.type = kind;
    delete f.format;
    if (kind !== "tags") delete f.values;
    if (typeof merged["x-currency"] === "string") f.currency = merged["x-currency"];
    if (typeof merged["x-min-items"] === "number") f.minItems = merged["x-min-items"];
    if (typeof merged["x-max-items"] === "number") f.maxItems = merged["x-max-items"];
    if (Array.isArray(merged["x-accept"])) f.accept = merged["x-accept"].map(String);
    if (typeof merged["x-max-bytes"] === "number") f.maxBytes = merged["x-max-bytes"];
  }
  if (typeof merged["x-label"] === "string") f.label = merged["x-label"];
  add("mapped", at, `Field ${name}: ${f.type}${f.format ? ` (${f.format})` : ""}${f.values ? ` one of ${f.values.join(", ")}` : ""}${f.optional ? ", optional" : f.default !== undefined ? `, default ${JSON.stringify(f.default)}` : ", required"}.`);
  name = f.name;
  return f;
}

/** The field types a document of ours names with `x-kind`: not an OpenAPI type of their own. */
const HOUSE_KINDS = new Set(["datetime", "text", "money", "url", "phone", "percent", "tags", "file", "image"]);

// ---------- state machine and actions ----------

const PAST: ((verb: string) => string[])[] = [
  (v) => [v, `${v}d`, `${v}ed`, `${v}ned`, `${v}ted`, `${v}ped`, `${v}ging`],
  (v) => (v.endsWith("e") ? [`${v}d`] : []),
  (v) => (v.endsWith("y") ? [`${v.slice(0, -1)}ied`] : []),
  (v) => (v.endsWith("t") || v.endsWith("p") || v.endsWith("g") || v.endsWith("n") ? [`${v}${v.at(-1)}ed`] : []),
];
const SYNONYMS: Record<string, string[]> = { complete: ["done", "completed"], finish: ["done", "finished"], cancel: ["canceled", "cancelled"], start: ["started", "inprogress", "active"], begin: ["started", "inprogress"], reopen: ["open", "reopened"], activate: ["active"], deactivate: ["inactive"], pay: ["paid"], send: ["sent"], publish: ["published"], approve: ["approved"], reject: ["rejected"], ship: ["shipped"], deliver: ["delivered"], close: ["closed"], open: ["open", "opened"], submit: ["submitted"], resolve: ["resolved"], archive: ["archived"], confirm: ["confirmed"], accept: ["accepted"], decline: ["declined"], hold: ["onhold", "held"], resume: ["active", "inprogress"] };

/** The state a verb moves to, by name: `cancel` -> `cancelled`, `ship` -> `shipped`. */
export function stateForVerb(verb: string, states: string[]): string | undefined {
  const norm = (s: string): string => s.toLowerCase().replace(/[^a-z]/g, "");
  const v = norm(verb);
  const candidates = new Set([...PAST.flatMap((f) => f(v)), ...(SYNONYMS[v] ?? [])]);
  return states.find((s) => candidates.has(norm(s)));
}

function applyActions(b: { props: Obj; res: DraftResource }, f: Found, res: DraftResource, built: Map<string, any>, add: (l: ReportEntry["level"], w: string, m: string) => void): void {
  const hintedField = f.actions.map((a) => a.route.op["x-transition"]?.field).find((n): n is string => typeof n === "string");
  const stateProp = hintedField ?? STATE_FIELDS.find((n) => isObj(b.props[n]) && Array.isArray(b.props[n].enum));
  const stateField = stateProp ? res.fields.find((x) => x.name === stateProp && x.values) : undefined;
  const transitions: { name: string; from: string[]; to: string; label?: string }[] = [];
  for (const a of f.actions) {
    const at = `POST /${f.seg}/{id}/${a.verb}`;
    const name = kebabPath(a.verb);
    if (!/^[a-z][a-z0-9-]*$/.test(name)) {
      add("unmapped", at, `The verb ${JSON.stringify(a.verb)} is not a valid action name; the route is not adopted.`);
      continue;
    }
    if (res.fields.some((x) => x.name === name) && false) continue;
    const op = a.route.op;
    const body = isObj(op.requestBody?.content) ? Object.keys(op.requestBody.content) : [];
    if (body.some((t) => /multipart|octet-stream|^image\/|^video\//.test(t))) {
      add("unmapped", at, `A file upload (${body.join(", ")}) is not adopted; the route stays outside the generated app.`);
      continue;
    }
    const hint = op["x-transition"];
    const counter = op["x-counter"];
    if (isObj(counter) && typeof counter.field === "string" && typeof counter.input === "string") {
      res.counters.push({ action: name, field: counter.field, input: counter.input, ...(typeof counter.floor === "number" ? { floor: counter.floor } : {}), ...(typeof counter.ceiling === "number" ? { ceiling: counter.ceiling } : {}) });
      add("mapped", at, `Counter on ${counter.field}.`);
      continue;
    }
    if (stateField && isObj(hint) && Array.isArray(hint.from) && typeof hint.to === "string") {
      transitions.push({ name, from: hint.from.map(String), to: hint.to, ...(typeof op["x-label"] === "string" ? { label: op["x-label"] } : {}) });
      add("mapped", at, `Transition ${name}: ${hint.from.join(", ")} -> ${hint.to}.`);
      continue;
    }
    const to = stateField ? stateForVerb(a.verb, stateField.values!) : undefined;
    if (stateField && to) {
      const from = stateField.values!.filter((s) => s !== to);
      transitions.push({ name, from, to });
      add("guess", at, `Read as transition ${name} of ${stateField.name}: ${from.join(", ")} -> ${to}, from the verb's name. Confirm the target state and which states it may start from (OpenAPI does not say); delete it to keep the route a custom action.`);
    } else {
      (res.actions ??= []).push({ name, ...(typeof op["x-label"] === "string" ? { label: op["x-label"] } : {}) });
      add("guess", at, `Kept as custom action ${name}: its handler stays hand-written (src/server/${kebabPath(res.name)}.custom.ts).`);
    }
  }
  if (transitions.length && stateField) {
    if (stateField.default === undefined) {
      stateField.default = stateField.values![0]!;
      delete stateField.optional;
      add("guess", `${res.name}.${stateField.name}`, `The state field has no default in the document; the first value ${JSON.stringify(stateField.default)} is the starting state. Confirm it.`);
    }
    delete stateField.readOnly;
    res.stateMachine = { field: stateField.name, transitions };
  }
  void built;
}

// ---------- the list's query parameters ----------

function applyList(b: { props: Obj }, route: Route | undefined, res: DraftResource, add: (l: ReportEntry["level"], w: string, m: string) => void): void {
  if (!route) return;
  const fieldNames = new Set([...res.fields.map((x) => x.name), ...res.refs.map((r) => r.field)]);
  const sortHint = route.op["x-default-sort"];
  if (isObj(sortHint) && typeof sortHint.field === "string" && fieldNames.has(sortHint.field)) res.sort = { field: sortHint.field, ...(sortHint.caseInsensitive === true ? { caseInsensitive: true } : {}) };
  const params = [...(Array.isArray(route.pathItem.parameters) ? route.pathItem.parameters : []), ...(Array.isArray(route.op.parameters) ? route.op.parameters : [])].filter((p: Obj) => p.in === "query");
  const fields = new Set([...res.fields.map((x) => x.name), ...res.refs.map((r) => r.field)]);
  const at = (p: string): string => `GET /${res.path} ?${p}`;
  const limit = params.find((p: Obj) => p.name === "limit");
  const offset = params.find((p: Obj) => p.name === "offset");
  for (const p of params) {
    const n = String(p.name);
    if (n === "limit" || n === "offset") continue;
    if (fields.has(n)) res.filters.push(n);
    else if (PAGING_OTHER.has(n)) add("unmapped", at(n), "Page-number or cursor paging is not in the spec (limit/offset is); the parameter is not adopted.");
    else if (SORT_PARAMS.has(n)) {
      const d = isObj(p.schema) && typeof p.schema.default === "string" ? p.schema.default : undefined;
      const fld = d?.replace(/^-/, "");
      if (res.sort) {
        // the hint already named it
      } else if (fld && fields.has(fld)) {
        res.sort = { field: fld };
        add("guess", at(n), `Default sort ${d} is read as sort by ${fld}; the spec has one fixed sort, not a sort parameter.`);
      } else add("unmapped", at(n), "A sort parameter is not adopted (the spec has one fixed sort).");
    } else if (SEARCH_PARAMS.has(n)) add("unmapped", at(n), "Search is not in the spec yet (Resource.search is planned); the parameter is not adopted.");
    else if (/^(.+?)(Min|Max|From|To|Before|After|Gte|Lte|Gt|Lt)$/.test(n) && fields.has(n.replace(/(Min|Max|From|To|Before|After|Gte|Lte|Gt|Lt)$/, ""))) add("unmapped", at(n), "A range filter is not in the spec yet (filters are exact-match); the parameter is not adopted.");
    else add("unmapped", at(n), "Not the name of a field, so it is not an exact-match filter; the parameter is not adopted.");
  }
  if (limit && offset) {
    const s = isObj(limit.schema) ? limit.schema : {};
    const max = typeof s.maximum === "number" ? s.maximum : 100;
    const def = typeof s.default === "number" ? Math.min(s.default, max) : Math.min(20, max);
    res.paginate = { defaultLimit: def, maxLimit: max };
    const shape = successSchema(route.op);
    const wrapped = isObj(shape?.properties) && isObj(shape.properties.items) && isObj(shape.properties.total);
    if (wrapped) add("mapped", at("limit/offset"), `paginate (default ${def}, max ${max}); the list answers { items, total }.`);
    else add("guess", at("limit/offset"), `Read as paginate (default ${def}, max ${max}); the generated list answers { items, total }, so clients of an API that answers a bare array must change.`);
  } else if (limit || offset) add("unmapped", at(limit ? "limit" : "offset"), "limit and offset must come as a pair to be paginate; not adopted.");
  void b;
}
