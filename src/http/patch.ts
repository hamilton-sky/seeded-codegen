// Edit mode: a change to an existing spec as a list of RFC 6902 operations (add, remove, replace, move, copy, test),
// with one addition: an array segment of a path may be a name instead of an index. `/resources/Booking/fields/status`
// is the field `status` of the resource `Booking`, whatever their positions. An element is found by its `name`, or,
// for an array of refs, by its `field`, so a change never depends on array positions (the failure JSON Patch is known
// for: shifted or miscounted indices). Indices and `-` (the end) still work. A patch applies whole or not at all, and
// each refusal says which operation, which path segment and what is there instead.
import type { ApiSpec } from "./spec";

export type PatchOp =
  | { op: "add" | "replace" | "test"; path: string; value: unknown }
  | { op: "remove"; path: string }
  | { op: "move" | "copy"; from: string; path: string };

export const PATCH_OPS = ["add", "remove", "replace", "move", "copy", "test"] as const;

/** The JSON Schema of a patch answer, `{ops: PatchOp[]}`, for structured output. */
export const PATCH_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["ops"],
  properties: {
    ops: {
      type: "array",
      minItems: 1,
      maxItems: 200,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["op", "path"],
        properties: {
          op: { enum: [...PATCH_OPS] },
          path: { type: "string" },
          from: { type: "string" },
          value: {},
        },
      },
    },
  },
} as const;

type Json = unknown;
type Container = Record<string, Json> | Json[];
const isObject = (v: unknown): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/** `/a/b~1c/0` -> ["a", "b/c", "0"]; null when it is not a JSON Pointer. */
export function parsePointer(path: string): string[] | null {
  if (path === "") return [];
  if (!path.startsWith("/")) return null;
  return path.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/** The key an array element is found by: its `name`, else its `field` (refs), else none. */
const keyOf = (el: Json): string | undefined => (isObject(el) ? (typeof el.name === "string" ? el.name : typeof el.field === "string" ? el.field : undefined) : undefined);

/** The names an array's elements go by, for a message. */
const namesIn = (arr: Json[]): string => {
  const names = arr.map(keyOf).filter((k): k is string => k !== undefined);
  return names.length ? names.join(", ") : `${arr.length} element${arr.length === 1 ? "" : "s"}, by index 0 to ${arr.length - 1}`;
};

class PatchError extends Error {}

/** The index a segment names in an array: a number, a name or key, or (for add) `-` as the end. */
function indexIn(arr: Json[], seg: string, at: string, forAdd: boolean): number {
  if (seg === "-") {
    if (forAdd) return arr.length;
    throw new PatchError(`${at}: "-" (the end of the array) can only be the last segment of an add's path.`);
  }
  if (/^(0|[1-9][0-9]*)$/.test(seg)) {
    const i = Number(seg);
    if (i < arr.length || (forAdd && i === arr.length)) return i;
    throw new PatchError(`${at}: index ${i} is past the end (the array has ${arr.length}: ${namesIn(arr)}).`);
  }
  const matches = arr.flatMap((el, i) => (keyOf(el) === seg ? [i] : []));
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) throw new PatchError(`${at}: ${matches.length} elements are named "${seg}"; use an index.`);
  const lower = arr.map(keyOf).find((k) => k?.toLowerCase() === seg.toLowerCase());
  throw new PatchError(`${at}: nothing here is named "${seg}"${lower ? ` (did you mean "${lower}"?)` : ""}; it holds ${namesIn(arr)}.`);
}

/** The container and the final segment for a path; the parent must exist. */
function locate(doc: Json, path: string, forAdd: boolean): { parent: Container; key: string | number } {
  const segs = parsePointer(path);
  if (segs === null) throw new PatchError(`path ${JSON.stringify(path)} is not a JSON Pointer: it must be "" or start with "/".`);
  if (!segs.length) throw new PatchError(`path "" is the whole spec; change its parts instead.`);
  let cur: Json = doc;
  let at = "";
  for (let i = 0; i < segs.length - 1; i++) {
    const seg = segs[i]!;
    at += `/${seg}`;
    if (Array.isArray(cur)) cur = cur[indexIn(cur, seg, at, false)];
    else if (isObject(cur)) {
      if (!(seg in cur)) throw new PatchError(`${at}: there is no "${seg}" here; it has ${Object.keys(cur).join(", ") || "nothing"}.`);
      cur = cur[seg];
    } else throw new PatchError(`${at}: ${JSON.stringify(cur)} is a value, not an object or array.`);
  }
  const last = segs[segs.length - 1]!;
  at += `/${last}`;
  if (Array.isArray(cur)) return { parent: cur, key: indexIn(cur, last, at, forAdd) };
  if (isObject(cur)) return { parent: cur, key: last };
  throw new PatchError(`${at}: its parent is a value, not an object or array.`);
}

function get(parent: Container, key: string | number, path: string): Json {
  if (Array.isArray(parent)) return parent[key as number];
  if (!(key in parent)) throw new PatchError(`${path}: there is no "${key}" here; it has ${Object.keys(parent).join(", ") || "nothing"}.`);
  return parent[key as string];
}

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

function addAt(doc: Json, path: string, value: Json): void {
  const { parent, key } = locate(doc, path, true);
  if (Array.isArray(parent)) {
    const k = keyOf(value);
    if (k !== undefined && parent.some((el) => keyOf(el) === k))
      throw new PatchError(`${path}: there is already an element named "${k}" here; replace it, or change it field by field.`);
    parent.splice(key as number, 0, clone(value));
  } else parent[key as string] = clone(value);
}

function removeAt(doc: Json, path: string): Json {
  const { parent, key } = locate(doc, path, false);
  const old = get(parent, key, path);
  if (Array.isArray(parent)) parent.splice(key as number, 1);
  else delete parent[key as string];
  return old;
}

/** Deep equality of two JSON values, for `test`. */
const same = (a: Json, b: Json): boolean => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const sortKeys = (v: Json): Json =>
  Array.isArray(v) ? v.map(sortKeys) : isObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;

/**
 * Applies `ops` to a copy of `spec`. Every operation applies, or none does: the result is the new spec, or the
 * refusals, one line each, naming the operation by its index (`ops[2] replace /resources/Booking/...: ...`).
 */
export function applySpecPatch(spec: ApiSpec, ops: unknown): { spec: ApiSpec } | { errors: string[] } {
  if (!Array.isArray(ops) || ops.length === 0) return { errors: ["ops must be a non-empty array of operations."] };
  const doc = clone(spec) as Json;
  for (const [i, raw] of ops.entries()) {
    const at = `ops[${i}]`;
    if (!isObject(raw)) return { errors: [`${at} must be an object { op, path, value? , from? }.`] };
    const { op, path, from } = raw as Record<string, unknown>;
    if (typeof op !== "string" || !(PATCH_OPS as readonly string[]).includes(op)) return { errors: [`${at}.op must be one of ${PATCH_OPS.join(", ")}.`] };
    if (typeof path !== "string") return { errors: [`${at} ${op}: path must be a string.`] };
    const where = `${at} ${op} ${path}`;
    try {
      switch (op) {
        case "add":
          if (!("value" in raw)) throw new PatchError("an add needs a value.");
          addAt(doc, path, raw.value);
          break;
        case "remove":
          removeAt(doc, path);
          break;
        case "replace": {
          if (!("value" in raw)) throw new PatchError("a replace needs a value.");
          const { parent, key } = locate(doc, path, false);
          get(parent, key, path);
          if (Array.isArray(parent)) parent[key as number] = clone(raw.value);
          else parent[key as string] = clone(raw.value);
          break;
        }
        case "test": {
          const { parent, key } = locate(doc, path, false);
          const actual = get(parent, key, path);
          if (!same(actual, raw.value)) throw new PatchError(`the value is ${JSON.stringify(actual)}, not ${JSON.stringify(raw.value)}.`);
          break;
        }
        case "move":
        case "copy": {
          if (typeof from !== "string") throw new PatchError(`a ${op} needs a "from" path.`);
          if (op === "move" && (path === from || path.startsWith(`${from}/`))) throw new PatchError(`cannot move ${from} into itself.`);
          const { parent, key } = locate(doc, from, false);
          const value = clone(get(parent, key, from));
          if (op === "move") removeAt(doc, from);
          addAt(doc, path, value);
          break;
        }
      }
    } catch (e) {
      if (e instanceof PatchError) return { errors: [`${where}: ${e.message}`] };
      throw e;
    }
  }
  return { spec: doc as ApiSpec };
}

/**
 * What a patch changed, as paths with names: `+ /resources/SlaPolicy`, `- /resources/Ticket/actions/archive`,
 * `~ /resources/Ticket/fields/priority/default`. For a review line per change, and to check nothing else moved.
 */
export function specDiff(before: unknown, after: unknown, at = ""): string[] {
  if (same(before, after)) return [];
  if (Array.isArray(before) && Array.isArray(after)) {
    const keyed = [...before, ...after].every((el) => keyOf(el) !== undefined);
    if (keyed) {
      const out: string[] = [];
      const b = new Map(before.map((el) => [keyOf(el)!, el]));
      const a = new Map(after.map((el) => [keyOf(el)!, el]));
      for (const [k, v] of b) if (!a.has(k)) out.push(`- ${at}/${k}`);
      else out.push(...specDiff(v, a.get(k), `${at}/${k}`));
      for (const k of a.keys()) if (!b.has(k)) out.push(`+ ${at}/${k}`);
      return out;
    }
    return [`~ ${at}`];
  }
  if (isObject(before) && isObject(after)) {
    const out: string[] = [];
    for (const k of Object.keys(before)) if (!(k in after)) out.push(`- ${at}/${k}`);
    else out.push(...specDiff(before[k], after[k], `${at}/${k}`));
    for (const k of Object.keys(after)) if (!(k in before)) out.push(`+ ${at}/${k}`);
    return out;
  }
  return [`~ ${at}`];
}
