// The part of a spec that decides the database: tables and columns, read straight from the spec JSON (never through
// the model), so a key that only exists in a newer spec version (Phase 1's exclusiveMin, minLength, compare ...) is read
// when it is there and ignored when it is not. A planner that compared model objects would silently see nothing.
import { snake, tableSqlName } from "../shared/naming";

/** The id column a resource has (`Resource.id`): its name and how the database stores it. Compared as a column named `id` is not. */
export type IdView = { type: "text" | "uuid" | "integer"; column: string };

export type ColType = "string" | "number" | "integer" | "boolean";
export const PG_TYPE: Record<ColType, string> = { string: "text", number: "double precision", integer: "integer", boolean: "boolean" };

/** A bound: `value` and whether the value itself is excluded. */
export type Bound = { value: number; exclusive: boolean };

export type ColView = {
  /** The spec's name (camelCase): the identity renames and backfills refer to. */
  field: string;
  /** The SQL column name. */
  column: string;
  type: ColType;
  notNull: boolean;
  /** JSON of the default, or undefined. */
  default?: string;
  unique: boolean;
  lower?: Bound;
  upper?: Bound;
  minLength?: number;
  maxLength?: number;
  values?: string[];
  /** A foreign key: the parent resource and the delete rule. */
  ref?: { resource: string; onDelete: string };
  /** A computed (generated) column's formula. */
  formula?: string;
  deprecated: boolean;
  renamedFrom?: string;
  backfillFrom?: string;
};

export type CompareView = { key: string; text: string };

export type TableView = {
  resource: string;
  table: string;
  renamedFrom?: string;
  id?: IdView;
  columns: Map<string, ColView>;
  compares: Map<string, CompareView>;
};

export type SchemaView = { tables: Map<string, TableView> };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The tighter of two lower bounds (or the one that exists). */
function tighter(a: Bound | undefined, b: Bound | undefined, lower: boolean): Bound | undefined {
  if (!a || !b) return a ?? b;
  if (a.value === b.value) return a.exclusive ? a : b;
  return lower === a.value > b.value ? a : b;
}

const FIELD_TYPES = new Set<string>(["string", "number", "integer", "boolean"]);

function fieldView(f: Record<string, unknown>, extra: Partial<ColView> = {}): ColView | undefined {
  const name = str(f.name);
  const type = typeof f.type === "string" && FIELD_TYPES.has(f.type) ? (f.type as ColType) : undefined;
  if (!name || !type) return undefined;
  const deprecated = f.deprecated === true;
  const min = num(f.min);
  const max = num(f.max);
  const xMin = num(f.exclusiveMin);
  const xMax = num(f.exclusiveMax);
  const lower = tighter(min !== undefined ? { value: min, exclusive: false } : undefined, xMin !== undefined ? { value: xMin, exclusive: true } : undefined, true);
  const upper = tighter(max !== undefined ? { value: max, exclusive: false } : undefined, xMax !== undefined ? { value: xMax, exclusive: true } : undefined, false);
  const values = Array.isArray(f.values) ? f.values.filter((v): v is string => typeof v === "string") : undefined;
  return {
    field: name,
    column: str(f.column) ?? snake(name),
    type,
    notNull: f.optional !== true && !deprecated,
    default: f.default === undefined ? undefined : JSON.stringify(f.default),
    unique: f.unique === true,
    lower,
    upper,
    minLength: num(f.minLength),
    maxLength: num(f.maxLength),
    values,
    deprecated,
    renamedFrom: str(f.renamedFrom),
    backfillFrom: str(f.backfillFrom),
    ...extra,
  };
}

/** Keys of a compare rule that make it the same rule; the message is only text. */
function compareViews(resource: Record<string, unknown>): Map<string, CompareView> {
  const out = new Map<string, CompareView>();
  for (const c of arr(resource.compare)) {
    if (!isObj(c)) continue;
    const key = `${String(c.left)} ${String(c.op)} ${String(c.right)}`;
    out.set(key, { key, text: key });
  }
  return out;
}

/** The webhook outbox table the house stack adds when a spec has webhooks. */
export const OUTBOX_TABLE = "codegen_webhook_outbox";

/** Every table a spec makes, keyed by resource name. A spec that is not an object with resources gives no tables. */
export function schemaView(spec: unknown): SchemaView {
  const tables = new Map<string, TableView>();
  const resources = isObj(spec) ? arr(spec.resources) : [];
  for (const r of resources) {
    if (!isObj(r)) continue;
    const resource = str(r.name);
    const path = str(r.path);
    if (!resource || !path) continue;
    const columns = new Map<string, ColView>();
    const stateField = isObj(r.stateMachine) ? str(r.stateMachine.field) : undefined;
    void stateField; // a state field is an ordinary text column: nothing to do differently
    for (const f of arr(r.fields)) {
      if (!isObj(f)) continue;
      const v = fieldView(f);
      if (v) columns.set(v.field, v);
    }
    for (const ref of arr(r.refs)) {
      if (!isObj(ref)) continue;
      const field = str(ref.field);
      const parent = str(ref.resource);
      if (!field || !parent) continue;
      columns.set(field, {
        field,
        column: str(ref.column) ?? snake(field),
        type: "string",
        notNull: true,
        unique: false,
        deprecated: false,
        ref: { resource: parent, onDelete: str(ref.onDelete) ?? "restrict" },
      });
    }
    const owner = str(r.owner);
    if (owner) columns.set(owner, { field: owner, column: snake(owner), type: "string", notNull: true, unique: false, deprecated: false });
    for (const c of arr(r.computed)) {
      if (!isObj(c)) continue;
      const v = fieldView({ ...c, optional: true });
      if (v) columns.set(v.field, { ...v, notNull: false, formula: str(c.formula) ?? "" });
    }
    const idType = isObj(r.id) && (r.id.type === "uuid" || r.id.type === "integer") ? r.id.type : "text";
    const id: IdView = { type: idType, column: (isObj(r.id) ? str(r.id.column) : undefined) ?? "id" };
    tables.set(resource, { resource, table: str(r.table) ?? tableSqlName(path), renamedFrom: str(r.renamedFrom), id, columns, compares: compareViews(r) });
  }
  if (isObj(spec) && arr(spec.webhooks).length > 0)
    tables.set(OUTBOX_TABLE, { resource: OUTBOX_TABLE, table: OUTBOX_TABLE, columns: new Map(), compares: new Map() });
  return { tables };
}
