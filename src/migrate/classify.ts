// Diff two schema views into classed operations. Pure: no files, no tools. See plan.ts for what becomes of them.
//
//   safe           old rows are untouched and stay valid: new table, optional or defaulted column, widened bound or
//                  length, new allowed value, dropped unique / compare, nullable again, deprecated.
//   needs-default  a required column with no default: every existing row would have no value.
//   destructive    data may be lost or rows may break: drop table / column, a type change, optional -> required,
//                  new unique, narrowed bound / length / values, a new compare rule, a changed formula or ref target.
//   rename         declared with `renamedFrom`; the data is kept.
import type { Backfill, MigrationOp, OpClass, OpKind, RenameColumn, RenameTable } from "./types";
import { type Bound, type ColView, PG_TYPE, type SchemaView, type TableView } from "./view";

export type Classified = {
  ops: MigrationOp[];
  errors: string[];
  notes: string[];
  renameTables: RenameTable[];
  renameColumns: RenameColumn[];
  backfills: Backfill[];
};

const quote = (s: string): string => `"${s}"`;

const showBound = (b: Bound | undefined, lower: boolean): string => (b ? `${lower ? (b.exclusive ? ">" : ">=") : b.exclusive ? "<" : "<="} ${b.value}` : "none");

/** "narrower" when `n` allows fewer values than `o`, "wider" when more, else "same". */
function compareBound(o: Bound | undefined, n: Bound | undefined, lower: boolean): "narrower" | "wider" | "same" {
  if (!o && !n) return "same";
  if (!o) return "narrower";
  if (!n) return "wider";
  if (o.value === n.value) return o.exclusive === n.exclusive ? "same" : n.exclusive ? "narrower" : "wider";
  return (n.value > o.value) === lower ? "narrower" : "wider";
}

function compareLength(o: number | undefined, n: number | undefined, lower: boolean): "narrower" | "wider" | "same" {
  if (o === n) return "same";
  if (o === undefined) return "narrower";
  if (n === undefined) return "wider";
  return (n > o) === lower ? "narrower" : "wider";
}

const defaultText = (c: ColView): string => (c.default !== undefined ? `, default ${c.default}` : "");
const sqlDefault = (c: ColView): string => `${PG_TYPE[c.type]}${c.notNull ? "" : ", optional"}${defaultText(c)}`;

export function classify(prev: SchemaView, next: SchemaView): Classified {
  const out: Classified = { ops: [], errors: [], notes: [], renameTables: [], renameColumns: [], backfills: [] };
  const consumedTables = new Set<string>();
  // old resource name -> new name, for the tables that are matched by renamedFrom: a ref to the old name is a ref to the new one
  const movedResources = new Map<string, string>();
  for (const t of next.tables.values())
    if (t.renamedFrom && t.renamedFrom !== t.resource && !prev.tables.has(t.resource) && prev.tables.has(t.renamedFrom)) movedResources.set(t.renamedFrom, t.resource);

  for (const t of next.tables.values()) {
    let old: TableView | undefined = prev.tables.get(t.resource);
    if (t.renamedFrom && t.renamedFrom !== t.resource) {
      if (old) {
        out.notes.push(`${t.resource}: "renamedFrom": "${t.renamedFrom}" was applied already; remove it from the spec.`);
      } else {
        const from = prev.tables.get(t.renamedFrom);
        if (!from) out.errors.push(`${t.resource}: "renamedFrom": "${t.renamedFrom}" matches no resource of the previous version. Check the old name, or remove renamedFrom.`);
        else if (consumedTables.has(from.resource) || next.tables.has(from.resource))
          out.errors.push(`${t.resource}: "renamedFrom": "${t.renamedFrom}" names a resource another one already took or that still exists.`);
        else old = from;
      }
    }
    if (!old) {
      addTable(out, t);
      continue;
    }
    consumedTables.add(old.resource);
    diffTable(out, old, t, movedResources);
  }

  for (const o of prev.tables.values()) {
    if (consumedTables.has(o.resource) || next.tables.has(o.resource)) continue;
    const like = [...next.tables.values()].filter((n) => !prev.tables.has(n.resource) && !n.renamedFrom && sameShape(o, n));
    const hint = like.length === 1 ? ` If ${like[0]!.resource} is the same table renamed, set "renamedFrom": "${o.resource}" on it.` : ` If it was only renamed, set "renamedFrom": "<old name>" on the new resource.`;
    push(out, {
      kind: "drop_table",
      class: "destructive",
      resource: o.resource,
      table: o.table,
      detail: `${o.resource} (table ${o.table}) is removed`,
      line: `! drop table ${o.table} (resource ${o.resource})`,
      refusal: `${o.resource} (table ${o.table}) would be dropped with all its rows. To keep the data, leave the resource in the spec (set "deprecated": true on its fields and stop using it) and drop it in a later change with --allow-destructive.${hint}`,
    });
  }
  return out;
}

/** Two tables with the same columns and types: a dropped one and an added one that probably are one table renamed. */
function sameShape(a: TableView, b: TableView): boolean {
  if (a.columns.size !== b.columns.size) return false;
  for (const [k, c] of a.columns) if (b.columns.get(k)?.type !== c.type) return false;
  return a.columns.size > 0;
}

function push(out: Classified, op: MigrationOp): void {
  out.ops.push(op);
}

function addTable(out: Classified, t: TableView): void {
  push(out, { kind: "add_table", class: "safe", resource: t.resource, table: t.table, detail: `new table ${t.table}`, line: `+ add table ${t.table} (resource ${t.resource})` });
  // A new table is empty: its required columns, unique rules and bounds cost nothing.
}

function diffTable(out: Classified, o: TableView, n: TableView, movedResources: ReadonlyMap<string, string>): void {
  if (o.table !== n.table) {
    out.renameTables.push({ from: o.table, to: n.table, resource: n.resource });
    const why = o.resource !== n.resource ? `resource ${o.resource} -> ${n.resource}` : "path changed";
    push(out, { kind: "rename_table", class: "rename", resource: n.resource, table: n.table, fromTable: o.table, detail: `table ${o.table} is renamed ${n.table}`, line: `~ rename table ${o.table} -> ${n.table} (${why}; keeps all rows)` });
  }
  diffId(out, o, n);
  const consumed = new Set<string>();
  const claimed = new Map<string, string>();
  const matched: [ColView | undefined, ColView][] = [];
  for (const c of n.columns.values()) {
    let old: ColView | undefined = o.columns.get(c.field);
    if (c.renamedFrom && c.renamedFrom !== c.field) {
      if (old) {
        out.notes.push(`${n.resource}.${c.field}: "renamedFrom": "${c.renamedFrom}" was applied already; remove it from the spec.`);
      } else {
        const from = o.columns.get(c.renamedFrom);
        if (!from) out.errors.push(`${n.resource}.${c.field}: "renamedFrom": "${c.renamedFrom}" matches no field of ${o.resource} in the previous version. Check the old name, or remove renamedFrom.`);
        else if (n.columns.has(from.field) && !(n.columns.get(from.field)!.renamedFrom))
          out.errors.push(`${n.resource}.${c.field}: "renamedFrom": "${c.renamedFrom}" names a field that still exists in the new spec.`);
        else if (claimed.has(from.field)) out.errors.push(`${n.resource}.${c.field} and ${n.resource}.${claimed.get(from.field)} both say they were renamed from "${from.field}".`);
        else {
          old = from;
          claimed.set(from.field, c.field);
        }
      }
    }
    if (old) consumed.add(old.field);
    matched.push([old, c]);
  }

  const dropped = [...o.columns.values()].filter((c) => !consumed.has(c.field) && !n.columns.has(c.field));
  const added = matched.filter(([old]) => !old).map(([, c]) => c);
  const movedFields = new Map(matched.filter(([old, c]) => old && old.field !== c.field).map(([old, c]) => [old!.field, c.field]));
  for (const [old, c] of matched) {
    if (!old) addColumn(out, o, n, c);
    else diffColumn(out, n, old, c, movedResources, movedFields);
  }
  for (const d of dropped) {
    const twin = added.find((a) => a.type === d.type && !a.backfillFrom);
    const hint = twin ? ` If it was renamed to ${n.resource}.${twin.field}, set "renamedFrom": "${d.field}" on that field.` : "";
    const contract = d.deprecated;
    push(out, {
      kind: "drop_column",
      class: "destructive",
      resource: n.resource,
      table: n.table,
      field: d.field,
      column: d.column,
      contract,
      detail: `${n.resource}.${d.field} is removed`,
      line: `! drop column ${n.resource}.${d.field}${contract ? " (was deprecated)" : ""}`,
      refusal: contract
        ? `${n.resource}.${d.field} is deprecated and would now be dropped for good, with its data. Drop it with --allow-destructive once nothing reads it.${hint}`
        : `${n.resource}.${d.field} would be dropped. To keep the data, set "deprecated": true on the field now (the column stays, hidden from the API) and drop it in a later change with --allow-destructive.${hint}`,
    });
  }
  diffCompares(out, o, n);
}

/** The primary key: another column name is a rename, another type is refused (every row's key and every reference to it would have to be converted). */
function diffId(out: Classified, o: TableView, n: TableView): void {
  const was = o.id ?? { type: "text", column: "id" };
  const now = n.id ?? { type: "text", column: "id" };
  const name = `${n.resource}.id`;
  if (was.type !== now.type) {
    push(out, {
      kind: "change_type",
      class: "destructive",
      resource: n.resource,
      table: n.table,
      field: "id",
      column: now.column,
      detail: `${name} changes type from ${was.type} to ${now.type}`,
      line: `! change type of ${name}: ${was.type} -> ${now.type}`,
      refusal: `${name} would change from ${was.type} to ${now.type}: every row's key, and every column that refers to it, would have to be converted. Add a new resource with the new key and move the rows; to apply it anyway use --allow-destructive.`,
    });
    return;
  }
  if (was.column !== now.column) {
    out.renameColumns.push({ table: n.table, from: was.column, to: now.column, resource: n.resource, field: "id" });
    push(out, { kind: "rename_column", class: "rename", resource: n.resource, table: n.table, field: "id", column: now.column, fromColumn: was.column, detail: `the id column of ${n.resource} is renamed ${was.column} -> ${now.column}`, line: `~ rename column ${was.column} -> ${now.column} of ${name} (keeps all values)` });
  }
}

function addColumn(out: Classified, o: TableView, n: TableView, c: ColView): void {
  const name = `${n.resource}.${c.field}`;
  const generated = c.formula !== undefined;
  const needs = c.notNull && c.default === undefined && !generated;
  const base = { resource: n.resource, table: n.table, field: c.field, column: c.column } as const;
  if (needs) {
    push(out, {
      ...base,
      kind: "add_column",
      class: "needs-default",
      detail: `${name} is required and has no default`,
      line: `? add column ${name} (${sqlDefault(c)}, required, no default)`,
      refusal: `${name} is required and has no default, so existing rows would have no value. Give it a default ("default": ...), or make it optional ("optional": true)${c.backfillFrom ? ", let backfillFrom fill it, and make it required in a later change" : ""}. --allow-destructive applies it as written, which fails while the table holds rows.`,
    });
  } else {
    push(out, { ...base, kind: "add_column", class: "safe", detail: `new column ${name}`, line: `+ add column ${name} (${generated ? `computed ${c.formula}` : sqlDefault(c)})` });
  }
  if (c.deprecated) out.notes.push(`${name} is added already deprecated.`);
  if (c.backfillFrom) {
    const src = o.columns.get(c.backfillFrom);
    if (!src) {
      out.errors.push(`${name}: "backfillFrom": "${c.backfillFrom}" matches no field of ${o.resource} in the previous version. It must name a column that already holds data.`);
    } else {
      out.backfills.push({ table: n.table, column: c.column, from: src.column, sqlType: PG_TYPE[c.type], resource: n.resource, field: c.field });
      push(out, { ...base, kind: "backfill", class: "safe", detail: `${name} is filled from ${n.resource}.${src.field}`, line: `+ backfill ${name} from ${n.resource}.${src.field} (${PG_TYPE[src.type]} -> ${PG_TYPE[c.type]})` });
    }
  }
}

/** `formula` with each renamed field's old name replaced by its new one, so a rename alone is not a changed formula. */
const followRenames = (formula: string | undefined, moved: ReadonlyMap<string, string>): string | undefined =>
  formula === undefined ? undefined : formula.replace(/[A-Za-z_]\w*/g, (word) => moved.get(word) ?? word);

function diffColumn(out: Classified, n: TableView, o: ColView, c: ColView, movedResources: ReadonlyMap<string, string>, movedFields: ReadonlyMap<string, string>): void {
  const name = `${n.resource}.${c.field}`;
  const base = { resource: n.resource, table: n.table, field: c.field, column: c.column } as const;
  const op = (kind: OpKind, cls: OpClass, detail: string, line: string, refusal?: string, extra: Partial<MigrationOp> = {}): void =>
    push(out, { ...base, kind, class: cls, detail, line, ...(refusal ? { refusal } : {}), ...extra });

  if (o.column !== c.column) {
    // The field was renamed, or only its `column` key changed (an existing database's name): either way the column is renamed and its values kept.
    out.renameColumns.push({ table: n.table, from: o.column, to: c.column, resource: n.resource, field: c.field });
    const what = o.field !== c.field ? `${n.resource}.${o.field} is renamed ${c.field}` : `the column of ${name} is renamed ${o.column} -> ${c.column}`;
    const line = o.field !== c.field ? `~ rename column ${n.resource}.${o.field} -> ${n.resource}.${c.field} (keeps all values)` : `~ rename column ${o.column} -> ${c.column} of ${name} (keeps all values)`;
    op("rename_column", "rename", what, line, undefined, { fromColumn: o.column });
  } else if (o.field !== c.field) out.notes.push(`${n.resource}.${o.field} is renamed ${c.field} in the code only: its column "${c.column}" keeps its name, so nothing is migrated.`);
  if (c.backfillFrom && o.field === c.field) out.notes.push(`${name}: "backfillFrom" only runs when the column is added; remove it from the spec.`);

  if (o.type !== c.type) {
    op("change_type", "destructive", `${name} changes type from ${o.type} to ${c.type}`, `! change type of ${name}: ${o.type} -> ${c.type}`,
      `${name} changes type from ${o.type} to ${c.type}, and existing values may not convert. Add a new field with "backfillFrom": "${o.field}", set "deprecated": true on ${o.field}, and drop ${o.field} in a later change with --allow-destructive.`);
    return; // the other differences are not worth a line until the type is settled
  }

  if (followRenames(o.formula, movedFields) !== c.formula) {
    op("change_formula", "destructive", `${name}'s formula changes`, `! change formula of ${name}`,
      `${name} changes how it is computed (or stops/starts being computed). Postgres cannot alter a generated column, so it is dropped and added again. Add a new computed field next to it, deprecate the old one, and drop it later with --allow-destructive.`, {});
  }
  const oldTarget = o.ref ? (movedResources.get(o.ref.resource) ?? o.ref.resource) : undefined;
  if (oldTarget !== c.ref?.resource) {
    op("change_ref", "destructive", `${name} points at another resource`, `! change reference of ${name}: ${o.ref?.resource ?? "none"} -> ${c.ref?.resource ?? "none"}`,
      `${name} would point at ${c.ref?.resource ?? "no resource"} instead of ${o.ref?.resource ?? "no resource"}, and existing ids may not exist there. Add a new ref, backfill it, and deprecate the old one.`);
  } else if (o.ref && c.ref && o.ref.onDelete !== c.ref.onDelete) {
    op("change_ref", "safe", `${name} onDelete ${o.ref.onDelete} -> ${c.ref.onDelete}`, `~ change onDelete of ${name}: ${o.ref.onDelete} -> ${c.ref.onDelete}`);
  }

  if (!o.deprecated && c.deprecated) op("deprecate", "safe", `${name} is deprecated`, `~ deprecate ${name} (the column stays and becomes optional; hidden from the API)`);
  else if (o.deprecated && !c.deprecated) op("undeprecate", "safe", `${name} is back in use`, `~ undeprecate ${name}`);

  if (o.notNull && !c.notNull && !(c.deprecated && !o.deprecated)) op("make_optional", "safe", `${name} becomes optional`, `~ make ${name} optional`);
  if (!o.notNull && c.notNull) {
    op("make_required", "destructive", `${name} becomes required`, `! make ${name} required`,
      `${name} would become required, and rows that hold no value would break the change. Keep it optional and backfill it first, or give it a default; to apply it anyway use --allow-destructive.`);
  }

  if (!o.unique && c.unique) {
    op("add_unique", "destructive", `${name} must be unique`, `! add unique to ${name}`,
      `${name} would become unique, and two existing rows may share a value. Check the data first; to apply it anyway use --allow-destructive.`);
  } else if (o.unique && !c.unique) op("drop_unique", "safe", `${name} is no longer unique`, `~ drop unique from ${name}`);

  if (o.default !== c.default) op("change_default", "safe", `${name} default ${o.default ?? "none"} -> ${c.default ?? "none"}`, `~ change default of ${name}: ${o.default ?? "none"} -> ${c.default ?? "none"}`);

  limit(op, name, "min", compareBound(o.lower, c.lower, true), showBound(o.lower, true), showBound(c.lower, true));
  limit(op, name, "max", compareBound(o.upper, c.upper, false), showBound(o.upper, false), showBound(c.upper, false));
  limit(op, name, "minLength", compareLength(o.minLength, c.minLength, true), String(o.minLength ?? "none"), String(c.minLength ?? "none"));
  limit(op, name, "maxLength", compareLength(o.maxLength, c.maxLength, false), String(o.maxLength ?? "none"), String(c.maxLength ?? "none"));

  if (c.values || o.values) {
    const was = new Set(o.values ?? []);
    const now = new Set(c.values ?? []);
    const removed = [...was].filter((v) => !now.has(v));
    const added = [...now].filter((v) => !was.has(v));
    if (!o.values && c.values)
      op("narrow_values", "destructive", `${name} may only hold ${c.values.map(quote).join(", ")}`, `! restrict ${name} to ${c.values.map(quote).join(", ")}`,
        `${name} would be limited to a list of values, and existing rows may hold others. Check the data first; to apply it anyway use --allow-destructive.`);
    else if (o.values && !c.values) op("widen_values", "safe", `${name} accepts any value`, `~ ${name} accepts any value`);
    else {
      if (removed.length)
        op("narrow_values", "destructive", `${name} no longer allows ${removed.map(quote).join(", ")}`, `! remove ${removed.map(quote).join(", ")} from the values of ${name}`,
          `${name} would no longer allow ${removed.map(quote).join(", ")}, and rows may still hold them. Keep the value until no row uses it, or move the rows first; to apply it anyway use --allow-destructive.`);
      if (added.length) op("widen_values", "safe", `${name} also allows ${added.map(quote).join(", ")}`, `+ add ${added.map(quote).join(", ")} to the values of ${name}`);
    }
  }
}

function limit(
  op: (kind: OpKind, cls: OpClass, detail: string, line: string, refusal?: string, extra?: Partial<MigrationOp>) => void,
  name: string,
  key: string,
  verdict: "narrower" | "wider" | "same",
  was: string,
  now: string,
): void {
  if (verdict === "same") return;
  if (verdict === "wider") op("widen_limit", "safe", `${name} ${key}: ${was} -> ${now}`, `~ widen ${key} of ${name}: ${was} -> ${now}`);
  else
    op("narrow_limit", "destructive", `${name} ${key}: ${was} -> ${now}`, `! narrow ${key} of ${name}: ${was} -> ${now}`,
      `${name} would have a tighter ${key} (${was} -> ${now}), and existing rows may break it. Check the data first; to apply it anyway use --allow-destructive.`);
}

function diffCompares(out: Classified, o: TableView, n: TableView): void {
  for (const [key] of n.compares) {
    if (o.compares.has(key)) continue;
    push(out, {
      kind: "add_compare",
      class: "destructive",
      resource: n.resource,
      table: n.table,
      detail: `${n.resource} gets the rule ${key}`,
      line: `! add rule to ${n.resource}: ${key}`,
      refusal: `${n.resource} would get the rule "${key}", and existing rows may already break it. Check the data first; to apply it anyway use --allow-destructive.`,
    });
  }
  for (const [key] of o.compares)
    if (!n.compares.has(key)) push(out, { kind: "drop_compare", class: "safe", resource: n.resource, table: n.table, detail: `${n.resource} loses the rule ${key}`, line: `~ drop rule from ${n.resource}: ${key}` });
}
