// A resource's `hooks` and `actions`, one of RESOURCE_VALIDATORS (src/http/spec.ts).
import { exportName } from "../shared/naming";
import type { ApiSpec, HookName, Resource } from "./spec";

/** A custom action's name: POST /<path>/:id/<name>. */
export const ACTION_NAME = /^[a-z][a-z0-9-]*$/;

/** The custom file's export for an action: its name in camel case, `mark-done` -> `markDone`; `delete` -> `deleteAction`. */
export const actionExportName = (name: string): string => exportName(name, "Action");

/**
 * hookAndActionErrors for these hook names: the house stack's checks of a resource's `hooks` and `actions`, which
 * validateApiSpec ignores. Tolerates hooks and actions of the wrong shape (a message, never a crash). The names come
 * in as an argument because src/http/spec.ts declares them and imports this file.
 */
export function hookAndActionValidator(hookNames: readonly HookName[]): (r: Resource, spec: ApiSpec) => string[] {
  return function hookAndActionErrors(r: Resource, spec: ApiSpec): string[] {
    const errors: string[] = [];
    const raw = r as unknown as { hooks?: unknown; actions?: unknown; hookSets?: unknown };
    const hooks: unknown[] = raw.hooks === undefined ? [] : Array.isArray(raw.hooks) ? raw.hooks : (errors.push(`${r.name}: hooks must be an array of hook names.`), []);
    const actions: unknown[] = raw.actions === undefined ? [] : Array.isArray(raw.actions) ? raw.actions : (errors.push(`${r.name}: actions must be an array of { name, label? }.`), []);

    const seenHooks = new Set<string>();
    const canUpdate = r.operations.includes("update") || r.operations.includes("replace") || r.counters.length > 0;
    for (const h of hooks) {
      if (typeof h !== "string" || !(hookNames as readonly string[]).includes(h)) {
        errors.push(`${r.name}: hook ${JSON.stringify(h)} is not a hook. Hooks: ${hookNames.join(", ")}.`);
        continue;
      }
      if (seenHooks.has(h)) {
        errors.push(`${r.name}: hook "${h}" is listed twice.`);
        continue;
      }
      seenHooks.add(h);
      if ((h === "beforeUpdate" || h === "afterUpdate") && !canUpdate)
        errors.push(`${r.name}: hook "${h}" would never run: the resource has no "update" or "replace" operation and no counter.`);
      if (h === "beforeDelete" && !r.operations.includes("delete")) errors.push(`${r.name}: hook "${h}" would never run: the resource has no "delete" operation.`);
    }

    if (raw.hookSets !== undefined) errors.push(...hookSetsErrors(r, raw.hookSets, seenHooks));

    // The routes an action's POST /<path>/:id/<name> must not shadow.
    const routes = new Map<string, string>();
    for (const c of r.counters) routes.set(c.action, `the counter route POST /${r.path}/:id/${c.action}`);
    for (const child of spec.resources)
      for (const ref of child.refs) if (ref.resource === r.name && ref.nestedList) routes.set(child.path, `the nested list route GET /${r.path}/:id/${child.path}`);
    const names = new Set<string>();
    const exportNames = new Map<string, string>();
    actions.forEach((a, i) => {
      if (typeof a !== "object" || a === null || Array.isArray(a) || typeof (a as { name?: unknown }).name !== "string") {
        errors.push(`${r.name}: actions[${i}] must be an object with a string "name" (and an optional string "label").`);
        return;
      }
      const { name, label } = a as { name: string; label?: unknown };
      if (label !== undefined && typeof label !== "string") errors.push(`${r.name}: action "${name}": label must be a string.`);
      if (!ACTION_NAME.test(name)) {
        errors.push(`${r.name}: action name ${JSON.stringify(name)} must match ${ACTION_NAME.source} (lower-case letters, digits and dashes, starting with a letter).`);
        return;
      }
      if (names.has(name)) {
        errors.push(`${r.name}: action "${name}" is declared twice.`);
        return;
      }
      names.add(name);
      const route = routes.get(name);
      if (route) errors.push(`${r.name}: action "${name}" clashes with ${route}; rename the action.`);
      const exported = actionExportName(name);
      if (!/^[a-z][A-Za-z0-9]*$/.test(exported)) {
        errors.push(`${r.name}: action name ${JSON.stringify(name)} has no function name: use single dashes between words and no dash at the end.`);
        return;
      }
      const other = exportNames.get(exported);
      if (other !== undefined) errors.push(`${r.name}: actions "${other}" and "${name}" would both be exported as ${exported}; rename one.`);
      else exportNames.set(exported, name);
    });
    return errors;
  };
}

/** The field names a hook may name in `hookSets`: the spec's fields, the ref fields, the owner and the computed values. */
function settableNames(r: Resource): string[] {
  return [...(Array.isArray(r.fields) ? r.fields.map((f) => f.name) : []), ...(Array.isArray(r.refs) ? r.refs.map((x) => x.field) : []), ...(r.owner ? [r.owner] : []), ...(Array.isArray(r.computed) ? r.computed.map((c) => c.name) : [])];
}

/** `hookSets`: the fields a hook may set or change; it needs a hook that writes, and each name must be a field. */
function hookSetsErrors(r: Resource, raw: unknown, hooks: Set<string>): string[] {
  if (!Array.isArray(raw)) return [`${r.name}: hookSets must be an array of field names.`];
  const errors: string[] = [];
  if (![...hooks].some((h) => h !== "beforeDelete"))
    errors.push(`${r.name}: hookSets names the fields a hook sets, but the resource has no beforeCreate, afterCreate, beforeUpdate or afterUpdate hook; add one or remove hookSets.`);
  const known = settableNames(r);
  const seen = new Set<string>();
  for (const name of raw) {
    if (typeof name !== "string" || !known.includes(name)) {
      errors.push(`${r.name}: hookSets names ${JSON.stringify(name)}, which is not a field. Fields: ${known.join(", ")}.`);
      continue;
    }
    if (seen.has(name)) errors.push(`${r.name}: hookSets lists "${name}" twice.`);
    seen.add(name);
  }
  return errors;
}
