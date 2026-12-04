// What a hook may change, for the generated tests. A test must never assert a value a declared hook can set: the
// courses target's beforeCreate hook seated the student, and the test expecting the default status failed.
// `hookSets` on a resource names the fields its hooks set; without it the answer is conservative (every server-set
// and defaulted field may be changed). Such a field is asserted for presence and type only.
import type { ApiModel, ModelField, ModelResource } from "./api-model";

const WRITING = ["beforeCreate", "afterCreate", "beforeUpdate", "afterUpdate"];
const BEFORE = ["beforeCreate", "beforeUpdate", "beforeDelete"];

/** A resource with a hook that writes a row (create or update). */
export const hasWritingHook = (r: Pick<ModelResource, "hooks">): boolean => (r.hooks ?? []).some((h) => WRITING.includes(h));

/** A resource with a hook that runs before the write and so may refuse it. */
export const hasBeforeHook = (r: Pick<ModelResource, "hooks">): boolean => (r.hooks ?? []).some((h) => BEFORE.includes(h));

/** Whether a hook of the resource may set or change this field. */
export function hookMaySet(r: ModelResource, f: Pick<ModelField, "name" | "server" | "default" | "required">): boolean {
  if (!hasWritingHook(r)) return false;
  if (r.hookSets !== undefined) return r.hookSets.includes(f.name);
  return f.server !== undefined || f.default !== undefined;
}

/** Whether creating a row of this resource may be refused by a hook: its own before-hook, or that of a resource it refers to (a parent is made first). */
export function mayBeRefused(model: ApiModel, r: ModelResource, seen: Set<string> = new Set()): boolean {
  if (seen.has(r.name)) return false;
  seen.add(r.name);
  if (hasBeforeHook(r)) return true;
  return r.refs.some((ref) => {
    const p = model.resources.find((x) => x.name === ref.resource);
    return p !== undefined && mayBeRefused(model, p, seen);
  });
}

/** The resources whose before-hook may refuse a write: their paths, for the generated tests' refusal check. */
export const hookedPaths = (model: ApiModel): string[] => model.resources.filter(hasBeforeHook).map((r) => `/${r.path}`);

/** A line of text a hook-set field's value is asserted by: present, and of its type (or null). */
export function presenceType(f: Pick<ModelField, "type" | "values">): string {
  return f.type === "integer" || f.type === "number" || f.type === "percent" ? "number" : f.type === "boolean" ? "boolean" : f.type === "tags" ? "object" : "string";
}
