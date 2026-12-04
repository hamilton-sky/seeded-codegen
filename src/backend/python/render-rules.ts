// What the Python router and the generated pytest tests share about a resource's business rules (spec.ts:
// stateMachine, whileParent, aggregates): Python literals, f-strings, a Where as SQLAlchemy conditions. The
// TypeScript counterpart is src/backend/render-rules.ts. Code strings only; nothing here runs in the app.
import { storedLiteral } from "../../model/formats";
import type { ModelResource } from "../../model/api-model";
import { conditionParts, whereEntries } from "../../http/business";
import type { Where } from "../../http/spec";
import { columnOf } from "../render-rules";
import { pyNum, pyStr } from "./names";

/** A JSON scalar as a Python literal. */
export function pyValue(v: unknown): string {
  if (typeof v === "string") return pyStr(v);
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return pyNum(v);
  throw new Error(`not a scalar: ${JSON.stringify(v)}`);
}

/** A tuple literal of strings: `("a",)`, `("a", "b")`. */
export const pyTuple = (xs: readonly string[]): string => `(${xs.map(pyStr).join(", ")}${xs.length === 1 ? "," : ""})`;

/**
 * A Python string from literal text and `{ expr }` parts: an f-string when any part is an expression (the text's braces
 * doubled), else a plain literal. JSON's escapes are Python's, so the text keeps its value.
 */
export function fstr(parts: (string | { expr: string })[]): string {
  if (parts.every((p) => typeof p === "string")) return pyStr(parts.join(""));
  const body = parts
    .map((p) => (typeof p === "string" ? JSON.stringify(p).slice(1, -1).replace(/\{/g, "{{").replace(/\}/g, "}}") : `{${p.expr}}`))
    .join("");
  return `f"${body}"`;
}

/** The Python expression of today's date as the TypeScript app reads it: UTC, YYYY-MM-DD. */
export const TODAY = "datetime.datetime.now(datetime.UTC).date().isoformat()";
/** The Python expression of the current instant as the TypeScript app reads it: UTC, to the millisecond, with a Z. */
export const NOW = `datetime.datetime.now(datetime.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")`;

/**
 * A Where on resource `r` as SQLAlchemy conditions over `col(name)` (each its own argument to `.where(...)`), in
 * whereEntries' fixed order. `uses.today` is set when a condition reads today's date (the module imports datetime).
 */
export function pyWhere(where: Where | undefined, r: ModelResource, col: (name: string) => string, uses: { today?: boolean }): string[] {
  const out: string[] = [];
  for (const [name, cond] of whereEntries(where)) {
    const c = col(name);
    const { key, value } = conditionParts(cond);
    const f = columnOf(r, name);
    const lit = (x: unknown): unknown => (f ? storedLiteral(f.type, f.currency, x) : x);
    const v = (x: unknown): string => {
      if (x === "today" && f?.format === "date") {
        uses.today = true;
        return TODAY;
      }
      if (x === "now" && f?.type === "datetime") {
        uses.today = true;
        return NOW;
      }
      return pyValue(lit(x));
    };
    switch (key) {
      case "eq":
        out.push(`${c} == ${v(value)}`);
        break;
      case "not":
        out.push(`${c} != ${v(value)}`);
        break;
      case "in":
        out.push(`${c}.in_([${(value as unknown[]).map((x) => pyValue(lit(x))).join(", ")}])`);
        break;
      default:
        out.push(`${c} ${{ lt: "<", lte: "<=", gt: ">", gte: ">=" }[key]} ${v(value)}`);
    }
  }
  return out;
}

/** "a" or "an" before a word. */
export const article = (word: string): string => (/^[aeiou]/i.test(word) ? "an" : "a");
