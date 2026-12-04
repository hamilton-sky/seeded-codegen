// Renders src/shared/<kebab>.ts: the zod create, replace and update schemas of one resource and their types.
// The rules and messages follow v2's checks in src/http/generate.ts, field by field.
import type { ApiModel, ModelResource, ModelField } from "../model/api-model";
import { compareRules, JS_OP } from "../model/compare";
import { kindOf, msg } from "../model/field-kinds";
import { TS_BACKEND_HEADER } from "../shared/headers";

const q = (s: string): string => JSON.stringify(s);
const err = (message: string): string => `{ error: ${q(message)} }`;

/** The base schema of one field: its kind's (src/model/kinds/), type first, then the checks in order. */
const fieldSchema = (f: ModelField): string => kindOf(f).zod(f);

type Mode = "create" | "replace" | "update";

/** One key of a schema object for the given mode. */
function entry(f: ModelField, mode: Mode): string {
  const base = `fields.${f.name}`;
  if (f.immutable && mode !== "create") return `z.never(${err(msg.immutable(f))}).optional()`;
  if (mode === "update") return `${base}.optional()`;
  if (mode === "create") return f.required ? base : `${base}.optional()`;
  // replace: required and default fields must be sent, optional fields may be left out.
  return f.optional ? `${base}.optional()` : base;
}

export function renderZod(r: ModelResource, _model: ApiModel): string {
  const T = r.name;
  const out: string[] = [];
  out.push(TS_BACKEND_HEADER);
  out.push(`import { z } from "zod";`);
  // The kinds beyond text, number and date bring their rules from src/shared/kinds.ts (the browser's forms run them too).
  const imports = [...new Set([...r.allFields, ...r.serverFields].flatMap((f) => [...(kindOf(f).zodImports ?? [])]))].sort();
  if (imports.length) out.push(`import { ${imports.join(", ")} } from "./kinds.ts";`);
  out.push(``);
  // Server-set fields (a state machine's field, readOnly fields) are checked when a client sends them, then dropped:
  // a value that is not valid is a 400, a valid one is ignored. An editable state field (stateMachine.editable) is kept
  // in replace and update, where the router checks the move. Owner and computed fields are in no schema at all, so a
  // value sent for them is dropped unchecked.
  const state = r.serverFields.find((f) => f.server === "state");
  const checked = r.serverFields.filter((f) => f.server === "state" || f.server === "readOnly");
  out.push(`const fields = {`, ...[...r.allFields, ...checked].map((f) => `  ${f.name}: ${fieldSchema(f)},`), `};`);
  // Rules between two fields (`compare`): a function the PATCH route also calls on the merged row, and a refinement of each schema.
  const rules = compareRules(r);
  const cast = (k: string): string => (k === "number" ? "number" : "string");
  if (rules.length)
    out.push(
      ``,
      `/** The first rule between two fields that a row breaks, as the 400 answers it; a rule with an empty side holds. */`,
      `export function crossed${T}Rules(row: Record<string, unknown>): { error: string; field: string } | undefined {`,
      ...rules.map(
        (x) =>
          `  if (row.${x.left.name} != null && row.${x.right.name} != null && !((row.${x.left.name} as ${cast(x.kind)}) ${JS_OP[x.op]} (row.${x.right.name} as ${cast(x.kind)}))) return { error: ${q(x.message)}, field: ${q(x.left.name)} };`,
      ),
      `  return undefined;`,
      `}`,
    );
  const refine = rules.length ? `.superRefine((v, ctx) => {\n  const c = crossed${T}Rules(v);\n  if (c) ctx.addIssue({ code: "custom", message: c.error, path: [c.field] });\n})` : "";
  for (const mode of ["create", "replace", "update"] as const) {
    const kept = (f: ModelField): boolean => f === state && r.sm?.editable === true && mode !== "create";
    const dropped = checked.filter((f) => !kept(f));
    const drop = dropped.length ? `.transform(({ ${dropped.map((f) => `${f.name}: _${f.name}`).join(", ")}, ...rest }) => rest)` : "";
    if (!checked.length) {
      out.push(``, `export const ${mode}${T}Schema = z.object({`, ...r.allFields.map((f) => `  ${f.name}: ${entry(f, mode)},`), `})${refine};`);
      continue;
    }
    out.push(
      ``,
      `export const ${mode}${T}Schema = z`,
      `  .object({`,
      ...r.allFields.map((f) => `    ${f.name}: ${entry(f, mode)},`),
      ...checked.map((f) => `    ${f.name}: fields.${f.name}.optional(),`),
      `  })${drop}${refine};`,
    );
  }
  out.push(``);
  for (const mode of ["create", "replace", "update"] as const) {
    out.push(`export type ${mode[0]!.toUpperCase()}${mode.slice(1)}${T} = z.infer<typeof ${mode}${T}Schema>;`);
  }
  return `${out.join("\n")}\n`;
}
