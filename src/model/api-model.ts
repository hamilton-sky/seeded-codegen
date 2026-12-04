// The model every renderer reads: the validated spec with the gaps filled (ref fields become fields, children are
// linked, server-set columns are split out) and parents ordered before children. The v1 and v2 generators aside,
// every renderer imports it from here.
import { type Formula, parseFormula } from "../http/business";
import { type Join, joinOf, type ListFilter, listFilters, searchFieldsOf, sortableOf } from "./lists";
import type { Aggregate, ApiSpec, Auth, Field, Guard, Job, Ref, Resource, Transition, Webhook } from "../http/spec";

/**
 * `server` marks a column no client writes (house stack): "readOnly" (a readOnly field), "state" (a stateMachine's
 * field), "owner" (set from the caller) or "computed" (worked out by the database from `formula`).
 */
export type ModelField = Field & { required: boolean; isRef?: Ref; server?: "readOnly" | "state" | "owner" | "computed" | "number"; formula?: Formula };
/** A guard or aggregate's children: the child resource and its ref field to this resource. */
export type ChildLink = { child: string; field: string };
export type ModelTransition = Omit<Transition, "guards"> & { guards: (Guard & ChildLink)[] };
export type ModelStateMachine = { field: string; initial: string; states: string[]; editable: boolean; transitions: ModelTransition[] };
/** An aggregate with its child resource (`child`) and the child's ref field to this resource (`ref`). */
export type ModelAggregate = Aggregate & {
  child: string;
  ref: string;
  /** The currency of a money field's sum, minimum, maximum or average: the answer is money, a decimal string at its scale. */
  currency?: string;
};
export type ModelResource = Resource & {
  /** The fields a client sends: the spec's fields (but server-set ones) and the ref fields. */
  allFields: ModelField[];
  /** The columns no client writes: readOnly fields, the state field, the owner field and computed fields. */
  serverFields: ModelField[];
  children: { child: string; ref: Ref }[];
  sm?: ModelStateMachine;
  /** Each aggregate with its child resource (`child`) and the child's ref field to this resource (`ref`). */
  aggs: ModelAggregate[];
  /** The fields that name a record: the spec's `title`, else inferred (see titleFieldsOf); empty when the resource has no text field. */
  titleFields: string[];
  /** Whether `titleFields` came from the spec (false: the generator guessed, which the lint warns about). */
  titleDeclared: boolean;
  /** Every list filter with its match and the query parameters it reads (`filters` holds the spec's entries as written). */
  filterSpecs: ListFilter[];
  /** The fields `?q=` searches: the spec's `search.fields`, else the title fields that are text; empty: no search. */
  searchFields: string[];
  /** The fields `?sort=` accepts. */
  sortFields: string[];
  /** The many-to-many links, each with its join table (the spec's `links`, worked out). */
  joins: Join[];
  /** The fields marked `deprecated`: columns that stay in the database (nullable) while the API, the forms and the tests no longer know them. */
  deprecatedFields: ModelField[];
};

/** The names a record is most often called by, in the order they are preferred as its title. */
export const TITLE_NAMES: readonly string[] = ["name", "title", "label", "subject", "summary", "reference", "code", "email"];

/**
 * The fields that name a record: the spec's `title` (a name or up to 3), else the first required text field called
 * name, title or label, then one whose camelCase name ends in Name or Title (fullName, jobTitle), then subject,
 * summary, reference, code or email, else the first text field. Text means a plain
 * string: not a ref, a date or a field with `values`.
 */
export function titleFieldsOf(r: Resource): { fields: string[]; declared: boolean } {
  const declared = r.title === undefined ? undefined : typeof r.title === "string" ? [r.title] : r.title;
  if (declared !== undefined) return { fields: declared, declared: true };
  const text = r.fields.filter((f) => f.type === "string" && f.values === undefined && f.format !== "date" && !f.readOnly && f.name !== r.stateMachine?.field);
  const required = text.filter((f) => !f.optional && f.default === undefined);
  const exact = (names: readonly string[]) => names.map((n) => required.find((f) => f.name === n)).find((f) => f !== undefined);
  const named =
    exact(TITLE_NAMES.slice(0, 3)) ?? required.find((f) => /[a-z](Name|Title)$/.test(f.name)) ?? exact(TITLE_NAMES.slice(3));
  const first = named ?? text[0];
  return { fields: first ? [first.name] : [], declared: false };
}
// Kept in its own module so a field kind can import it without a cycle through this one (this module imports lists.ts,
// which reads the kinds).
export { declaresCustom } from "./declares";

/** `audit` as the renderers read it: who may read the log, and the resources it covers. */
export type ModelAudit = { readers: string[]; resources: string[] };

/**
 * `auth.roles` of a workspace app include `admin`: the role of whoever creates a workspace (added here when the spec
 * does not name it).
 */
export type ApiModel = { resources: ModelResource[]; auth?: Auth; audit?: ModelAudit; jobs: Job[]; webhooks: Webhook[] };

/** Whether every row belongs to a workspace (`auth.workspaces`). */
export const hasWorkspaces = (model: ApiModel): boolean => model.auth?.workspaces === true;

/** Whether writes to the resource go in the audit log. */
export const isAudited = (model: ApiModel, r: { name: string }): boolean => model.audit?.resources.includes(r.name) === true;

/** The one ref field of resource `child` that points at `parent` (validateHouseSpec makes sure there is exactly one). */
const refField = (byName: Map<string, Resource>, child: string, parent: string): string => byName.get(child)!.refs.find((r) => r.resource === parent)!.field;

/** Fill the gaps (ref fields become fields, children are linked) and order parents before children. */
export function buildApiModel(spec: ApiSpec): ApiModel {
  const byName = new Map(spec.resources.map((r) => [r.name, r]));
  const ordered: Resource[] = [];
  const seen = new Set<string>();
  const visit = (r: Resource) => {
    if (seen.has(r.name)) return;
    seen.add(r.name);
    for (const ref of r.refs) visit(byName.get(ref.resource)!);
    ordered.push(r);
  };
  spec.resources.forEach(visit);
  const resources: ModelResource[] = ordered.map((full) => {
    // A deprecated field is out of the API: the rest of the model never sees it (only the database keeps its column).
    const r: Resource = full.fields.some((f) => f.deprecated === true) ? { ...full, fields: full.fields.filter((f) => f.deprecated !== true) } : full;
    const stateField = r.stateMachine?.field;
    const serverOf = (f: Field): ModelField["server"] => (f.name === stateField ? "state" : f.name === r.number?.field ? "number" : f.readOnly ? "readOnly" : undefined);
    const sm = r.stateMachine;
    const smField = sm ? r.fields.find((f) => f.name === sm.field) : undefined;
    return {
      ...r,
      allFields: [
        ...r.fields.filter((f) => !serverOf(f)).map((f) => ({ ...f, required: !f.optional && f.default === undefined })),
        ...r.refs.map((ref) => ({ name: ref.field, type: "string" as const, required: true, isRef: ref, ...(ref.column !== undefined ? { column: ref.column } : {}) })),
      ],
      serverFields: [
        ...r.fields.filter((f) => serverOf(f)).map((f) => ({ ...f, required: false, server: serverOf(f) })),
        ...(r.owner ? [{ name: r.owner, type: "string" as const, required: false, server: "owner" as const }] : []),
        ...(r.computed ?? []).map((c) => ({ name: c.name, type: c.type, ...(c.type === "money" ? { currency: c.currency ?? "EUR" } : {}), optional: true, required: false, server: "computed" as const, formula: parseFormula(c.formula) as Formula })),
      ],
      children: [],
      sm:
        sm && smField
          ? {
              field: sm.field,
              initial: String(smField.default),
              states: smField.values ?? [],
              editable: sm.editable === true,
              transitions: sm.transitions.map((t) => ({
                ...t,
                guards: (t.guards ?? []).map((g) => ({ ...g, child: g.children, field: refField(byName, g.children, r.name) })),
              })),
            }
          : undefined,
      aggs: (r.aggregates ?? []).map((a) => {
        const of = byName.get(a.children)?.fields.find((f) => f.name === a.field);
        return { ...a, child: a.children, ref: refField(byName, a.children, r.name), ...(of?.type === "money" ? { currency: of.currency ?? "EUR" } : {}) };
      }),
      titleFields: titleFieldsOf(r).fields,
      titleDeclared: titleFieldsOf(r).declared,
      filterSpecs: [],
      searchFields: [],
      sortFields: sortableOf(r),
      joins: (r.links ?? []).map((l) => joinOf(r, byName.get(l.resource)!, l.field, l.label)),
      deprecatedFields: full.fields.filter((f) => f.deprecated === true).map((f) => ({ ...f, optional: true, default: undefined, unique: undefined, required: false })),
    };
  });
  for (const r of resources) {
    const columns = [...r.allFields, ...r.serverFields];
    r.filterSpecs = listFilters(r, [...columns, ...r.refs.map((x) => ({ name: x.field, type: "string" as const })), ...r.joins.map((j) => ({ name: j.field, type: "string" as const }))]);
    r.searchFields = r.operations.includes("list") ? searchFieldsOf(r, r.titleFields) : [];
  }
  for (const r of resources)
    for (const ref of r.refs) resources.find((p) => p.name === ref.resource)!.children.push({ child: r.name, ref });
  const auth = spec.auth?.workspaces === true && !spec.auth.roles.includes("admin") ? { ...spec.auth, roles: [...spec.auth.roles, "admin"] } : spec.auth;
  const audit: ModelAudit | undefined =
    spec.audit === undefined
      ? undefined
      : { readers: (spec.audit === true ? undefined : spec.audit.readers) ?? ["admin"], resources: (spec.audit === true ? undefined : spec.audit.resources) ?? resources.map((r) => r.name) };
  return { resources, auth, audit, jobs: spec.jobs ?? [], webhooks: spec.webhooks ?? [] };
}
