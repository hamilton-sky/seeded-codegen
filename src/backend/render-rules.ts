// What the router, the jobs file and the generated tests share about a resource's business rules: which routes run in a
// transaction, which events a webhook listens to, the code of a Where, and the column lookup that includes server-set
// columns. Code strings only; nothing here runs in the app.
import type { ApiModel } from "../http/generate";
import { conditionParts, whereEntries } from "../http/business";
import type { Rule, Where } from "../http/spec";
import { tableConst } from "./names";

type ModelResource = ApiModel["resources"][number];
type ModelField = ModelResource["allFields"][number];

const q = (s: string): string => JSON.stringify(s);

/** Every column of the resource but id and createdAt: client fields, then server-set ones. */
export const columnsOf = (r: ModelResource): ModelField[] => [...r.allFields, ...r.serverFields];

/** The column of the resource named `name` (client or server-set). */
export const columnOf = (r: ModelResource, name: string): ModelField | undefined => columnsOf(r).find((f) => f.name === name);

/** Whether any webhook listens to `<T>.<event>`. */
export const emits = (model: ApiModel, r: ModelResource, event: string): boolean => model.webhooks.some((w) => w.events.includes(`${r.name}.${event}`));

/** Whether any webhook listens to any event of the resource. */
export const emitsAny = (model: ApiModel, r: ModelResource): boolean => model.webhooks.some((w) => w.events.some((e) => e.startsWith(`${r.name}.`)));

export type WriteOp = "create" | "update" | "delete";

/** The refs whose whileParent guards `op`. */
export const whileParentRefs = (r: ModelResource, op: WriteOp) =>
  r.refs.filter((ref) => ref.whileParent && (ref.whileParent.operations ?? ["create", "update", "delete"]).includes(op));

/** The rule for an operation, or undefined when it is open (no permissions, or the operation left out). */
export const ruleFor = (r: ModelResource, op: "create" | "read" | "update" | "delete"): Rule | undefined => r.permissions?.[op];

/** The rule for a transition, custom action or counter: its own, else the update rule. */
export const actionRule = (r: ModelResource, name: string): Rule | undefined => r.permissions?.actions?.[name] ?? r.permissions?.update;

/** Whether the resource needs the caller's user anywhere. */
export const needsUser = (r: ModelResource): boolean => r.permissions !== undefined || r.owner !== undefined;

/** Whether the resource uses anything that runs its writes in transactions with the hooks runtime's types. */
export const usesTx = (model: ApiModel, r: ModelResource): boolean =>
  (r.hooks?.length ?? 0) > 0 || (r.actions?.length ?? 0) > 0 || r.sm !== undefined || r.refs.some((ref) => ref.whileParent) || emitsAny(model, r);

/**
 * A Where as one drizzle condition over `table` (e.g. `schema.tasks`): `and(eq(...), ...)`, or the single condition.
 * `use` collects the drizzle-orm functions it needs. A date comparison with "today" reads the server's date (UTC).
 */
export function whereCode(where: Where | undefined, r: ModelResource, table: string, use: Set<string>): string[] {
  const parts: string[] = [];
  for (const [name, cond] of whereEntries(where)) {
    const col = `${table}.${name}`;
    const { key, value } = conditionParts(cond);
    const v = (x: unknown): string => (x === "today" && columnOf(r, name)?.format === "date" ? "new Date().toISOString().slice(0, 10)" : JSON.stringify(x));
    switch (key) {
      case "eq":
        use.add("eq");
        parts.push(`eq(${col}, ${v(value)})`);
        break;
      case "not":
        use.add("ne");
        parts.push(`ne(${col}, ${v(value)})`);
        break;
      case "in":
        use.add("inArray");
        parts.push(`inArray(${col}, ${JSON.stringify(value)})`);
        break;
      default:
        use.add(key);
        parts.push(`${key}(${col}, ${v(value)})`);
    }
  }
  return parts;
}

/** A Where in words, for messages: `status not done`, `quantity at least 2`. */
export function whereWords(where: Where | undefined): string {
  const words = whereEntries(where).map(([name, cond]) => {
    const { key, value } = conditionParts(cond);
    const v = Array.isArray(value) ? value.join(" or ") : String(value);
    const op = { eq: "", not: "not ", in: "", lt: "before or below ", lte: "at most ", gt: "after or above ", gte: "at least " }[key];
    return `${name} ${op}${v}`;
  });
  return words.length ? ` with ${words.join(" and ")}` : "";
}

/** The table expression of a resource by name: `schema.orderLines`. */
export const tableOf = (model: ApiModel, name: string): string => `schema.${tableConst(model.resources.find((x) => x.name === name)!.path)}`;

/** `[a, b]` as a TypeScript array literal of strings. */
export const strings = (xs: readonly string[]): string => `[${xs.map(q).join(", ")}]`;
