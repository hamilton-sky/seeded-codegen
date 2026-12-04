// A resource's `compare` rules (field vs field), resolved against its fields: the one place both backends, the tests
// and the samples read them from. A rule holds when either side is empty (a SQL CHECK is null then and passes).
import type { Compare } from "../http/spec";
import type { ModelField, ModelResource } from "./api-model";
import { msg } from "./kind-support";

export type CompareRule = {
  /** 1-based position in the spec, as the CHECK's name `<table>_cmp_<n>` has it. */
  n: number;
  left: ModelField;
  right: ModelField;
  op: Compare["op"];
  /** The message: the spec's own, else `End date must be after start date`. */
  message: string;
  /** Both sides are dates (strings in YYYY-MM-DD order), else numbers (or, for `ne`, texts). */
  kind: "date" | "datetime" | "number" | "text";
};

/** Each rule of the resource with its two fields; a rule naming a field that is not there is skipped (the validator refuses it). */
export function compareRules(r: ModelResource): CompareRule[] {
  const rules: CompareRule[] = [];
  (r.compare ?? []).forEach((c, i) => {
    const left = r.allFields.find((f) => f.name === c.left);
    const right = r.allFields.find((f) => f.name === c.right);
    if (!left || !right) return;
    const kind = left.type === "datetime" ? "datetime" : left.format === "date" ? "date" : left.type === "string" ? "text" : "number";
    rules.push({ n: i + 1, left, right, op: c.op, message: msg.compareMessage(left, c.op, right, c.message), kind });
  });
  return rules;
}

/** The SQL operator of each op. */
export const SQL_OP: Record<Compare["op"], string> = { lt: "<", lte: "<=", gt: ">", gte: ">=", ne: "<>" };
/** The JavaScript operator of each op (strict inequality for `ne`). */
export const JS_OP: Record<Compare["op"], string> = { lt: "<", lte: "<=", gt: ">", gte: ">=", ne: "!==" };
/** The Python operator of each op. */
/** The Python operator that is true when a rule is broken (ruff refuses `not a != b`). */
export const PY_BREAKS: Record<Compare["op"], string> = { lt: ">=", lte: ">", gt: "<=", gte: "<", ne: "==" };
export const PY_OP: Record<Compare["op"], string> = { lt: "<", lte: "<=", gt: ">", gte: ">=", ne: "!=" };

/** Whether `a op b` holds. */
export function holds(op: Compare["op"], a: number | string, b: number | string): boolean {
  switch (op) {
    case "lt":
      return a < b;
    case "lte":
      return a <= b;
    case "gt":
      return a > b;
    case "gte":
      return a >= b;
    case "ne":
      return a !== b;
  }
}

/** The name of a compare rule's CHECK constraint: `<table>_cmp_<n>`. */
export const compareCheckName = (sqlName: string, rule: CompareRule): string => `${sqlName}_cmp_${rule.n}`;
