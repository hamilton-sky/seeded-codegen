// What the Python router and the generated pytest tests share about a resource's business rules (spec.ts:
// stateMachine, whileParent, aggregates): Python literals, f-strings, a Where as SQLAlchemy conditions. The
// TypeScript counterpart is src/backend/render-rules.ts. Code strings only; nothing here runs in the app.
import type { ApiModel } from "../../http/generate";
import { conditionParts, whereEntries } from "../../http/business";
import type { Where } from "../../http/spec";
import { columnOf } from "../render-rules";
import { pyNum, pyStr } from "./names";

type ModelResource = ApiModel["resources"][number];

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

/**
 * A Where on resource `r` as SQLAlchemy conditions over `col(name)` (each its own argument to `.where(...)`), in
 * whereEntries' fixed order. `uses.today` is set when a condition reads today's date (the module imports datetime).
 */
export function pyWhere(where: Where | undefined, r: ModelResource, col: (name: string) => string, uses: { today?: boolean }): string[] {
  const out: string[] = [];
  for (const [name, cond] of whereEntries(where)) {
    const c = col(name);
    const { key, value } = conditionParts(cond);
    const v = (x: unknown): string => {
      if (x === "today" && columnOf(r, name)?.format === "date") {
        uses.today = true;
        return TODAY;
      }
      return pyValue(x);
    };
    switch (key) {
      case "eq":
        out.push(`${c} == ${v(value)}`);
        break;
      case "not":
        out.push(`${c} != ${v(value)}`);
        break;
      case "in":
        out.push(`${c}.in_([${(value as unknown[]).map(pyValue).join(", ")}])`);
        break;
      default:
        out.push(`${c} ${{ lt: "<", lte: "<=", gt: ">", gte: ">=" }[key]} ${v(value)}`);
    }
  }
  return out;
}

/** "a" or "an" before a word. */
export const article = (word: string): string => (/^[aeiou]/i.test(word) ? "an" : "a");
