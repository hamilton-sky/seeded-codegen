// `table`, `column` and `id` (existing databases, see docs/adopt.md): where the spec's tables and columns live when they
// are not named by the generator's rules. The API and the code keep the spec's names; only the SQL uses these. One of
// HOUSE_VALIDATORS (src/http/spec.ts). Tolerates any shape; messages are written for the model to read and fix.
import { snake, tableSqlName } from "../shared/naming";
import type { ApiSpec } from "./spec";

/** A table or column name the generator writes into SQL between double quotes: letters, digits and `_`, 63 at most. */
export const SQL_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
export const ID_TYPES = ["text", "uuid", "integer"] as const;

/** JSON Schema pieces for src/http/house-schema.ts to merge in. */
export const STORAGE_JSON_SCHEMA = {
  field: { column: { type: "string", pattern: SQL_NAME.source } },
  ref: { column: { type: "string", pattern: SQL_NAME.source } },
  resource: {
    table: { type: "string", pattern: SQL_NAME.source },
    id: { type: "object", additionalProperties: false, required: ["type"], properties: { type: { enum: [...ID_TYPES] }, column: { type: "string", pattern: SQL_NAME.source } } },
  },
} as const;

/** Tables the generator itself makes (src/backend/render.ts and backend-runtime/optional/): a resource's table may not take these names. */
export const GENERATED_TABLES: ReadonlySet<string> = new Set(["codegen_webhook_outbox", "codegen_number_sequences", "codegen_audit_log", "auth_user", "auth_session", "auth_account", "auth_verification", "auth_workspace", "auth_membership", "auth_active_workspace"]);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function storageErrors(spec: ApiSpec): string[] {
  const errors: string[] = [];
  const tables = new Map<string, string>();
  for (const r of list(spec?.resources)) {
    if (!isObject(r)) continue;
    const name = str(r.name) ?? "?";
    const path = str(r.path);
    const table = r.table === undefined ? undefined : str(r.table);
    if (r.table !== undefined && (table === undefined || !SQL_NAME.test(table))) errors.push(`${name}.table "${String(r.table)}" is not a table name: letters, digits and _, starting with a letter or _, at most 63.`);
    const sql = table !== undefined && SQL_NAME.test(table) ? table : path !== undefined ? tableSqlName(path) : undefined;
    if (sql !== undefined) {
      if (GENERATED_TABLES.has(sql.toLowerCase())) errors.push(`${name}: the table name "${sql}" is one the generated app uses itself; set "table" to another name (or change the path).`);
      const other = tables.get(sql.toLowerCase());
      if (other) errors.push(`${name} and ${other} are both stored in the table "${sql}" (names compare without case); give one of them another "table".`);
      else tables.set(sql.toLowerCase(), name);
    }

    let idColumn = "id";
    if (r.id !== undefined) {
      if (!isObject(r.id)) errors.push(`${name}.id must be an object: { "type": "text" | "uuid" | "integer", "column": "<name>" }.`);
      else {
        if (!(ID_TYPES as readonly unknown[]).includes(r.id.type)) errors.push(`${name}.id.type must be one of ${ID_TYPES.join(", ")}.`);
        if (r.id.column !== undefined) {
          if (typeof r.id.column !== "string" || !SQL_NAME.test(r.id.column)) errors.push(`${name}.id.column "${String(r.id.column)}" is not a column name: letters, digits and _, starting with a letter or _, at most 63.`);
          else idColumn = r.id.column;
        }
        for (const k of Object.keys(r.id)) if (k !== "type" && k !== "column") errors.push(`${name}.id.${k} is not a key of id (type and column are).`);
      }
    }

    // Every column of the table: the generated ones, the id, then each field and ref by the name it has in SQL. Two fields of
    // one name are the field validators' business; a clash is reported only when a `column` (or the id) is part of it.
    const used = new Map<string, { what: string; explicit: boolean }>([["created_at", { what: "the generated createdAt", explicit: false }], [idColumn.toLowerCase(), { what: r.id !== undefined ? "the id column" : "the generated id", explicit: r.id !== undefined }]]);
    if (spec.auth && isObject(spec.auth) && spec.auth.workspaces === true) used.set("workspace_id", { what: "the workspace the row belongs to", explicit: false });
    if (r.archive === true) used.set("archived_at", { what: "the archive time", explicit: false });
    const take = (field: string, column: string | undefined, what: string): void => {
      const real = column ?? snake(field);
      const clash = used.get(real.toLowerCase());
      if (clash && (clash.explicit || column !== undefined)) errors.push(`${name}: ${what} would be the column "${real}", which is already ${clash.what}; give it another "column".`);
      else if (!clash) used.set(real.toLowerCase(), { what: `the column of ${what}`, explicit: column !== undefined });
    };
    for (const f of list(r.fields)) {
      if (!isObject(f) || typeof f.name !== "string") continue;
      if (f.column !== undefined && (typeof f.column !== "string" || !SQL_NAME.test(f.column))) {
        errors.push(`${name}.${f.name}.column "${String(f.column)}" is not a column name: letters, digits and _, starting with a letter or _, at most 63.`);
        continue;
      }
      take(f.name, str(f.column), `${name}.${f.name}`);
    }
    for (const ref of list(r.refs)) {
      if (!isObject(ref) || typeof ref.field !== "string") continue;
      if (ref.column !== undefined && (typeof ref.column !== "string" || !SQL_NAME.test(ref.column))) {
        errors.push(`${name}.${ref.field}.column "${String(ref.column)}" is not a column name: letters, digits and _, starting with a letter or _, at most 63.`);
        continue;
      }
      take(ref.field, str(ref.column), `${name}.${ref.field}`);
    }
    if (typeof r.owner === "string") take(r.owner, undefined, `${name}.${r.owner}`);
    for (const c of list(r.computed)) if (isObject(c) && typeof c.name === "string") take(c.name, undefined, `${name}.${c.name}`);
  }
  return errors;
}
