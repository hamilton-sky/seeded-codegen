// The shape of a spec's `checks`, one of HOUSE_VALIDATORS (src/http/spec.ts). HOUSE_SPEC_JSON_SCHEMA
// (src/http/house-schema.ts) is built from the same declarations.
import type { ApiSpec } from "./spec";

/** A check's name, which becomes a file name in the app. */
export const CHECK_NAME = /^[a-z][a-z0-9_]{0,40}$/;
/** A check's steps: at least one, at most this many. */
export const MAX_CHECK_STEPS = 50;
/** The keys a check's step may have: a string action and description, and an optional object extra. */
export const STEP_KEYS: readonly string[] = ["action", "description", "extra"];

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The shape of `checks` (a check's `name` becomes a file name in the app). Whether each step's block and params exist
 * is the stepper's to say: src/backend/build.ts validates them with it. Tolerates any shape (a message, never a crash).
 */
export function checkErrors(spec: ApiSpec): string[] {
  const raw = (spec as unknown as { checks?: unknown }).checks;
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [`checks must be an array of { name, description, steps }.`];
  const errors: string[] = [];
  const seen = new Map<string, number>();
  raw.forEach((c: unknown, i: number) => {
    if (!isPlainObject(c)) {
      errors.push(`checks[${i}] must be an object with name, description and steps.`);
      return;
    }
    const { name, description, steps } = c;
    let at = `checks[${i}]`;
    if (typeof name !== "string" || !CHECK_NAME.test(name)) errors.push(`checks[${i}]: name must match ${CHECK_NAME.source}`);
    else {
      at = `checks[${i}] "${name}"`;
      const first = seen.get(name);
      if (first !== undefined) errors.push(`checks[${i}]: name "${name}" is already used by checks[${first}]; check names must be unique.`);
      else seen.set(name, i);
    }
    if (typeof description !== "string" || !description.trim()) errors.push(`${at}: description must be a non-empty string.`);
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_CHECK_STEPS) {
      errors.push(`${at}: steps must be an array of 1 to ${MAX_CHECK_STEPS} steps.`);
      return;
    }
    steps.forEach((s: unknown, j: number) => {
      if (!isPlainObject(s)) {
        errors.push(`${at}: steps[${j}] must be an object with a string action and description, and an optional object extra.`);
        return;
      }
      if (typeof s.action !== "string") errors.push(`${at}: steps[${j}].action must be a string, the name of a block in the stepper book.`);
      if (typeof s.description !== "string") errors.push(`${at}: steps[${j}].description must be a string.`);
      if (s.extra !== undefined && !isPlainObject(s.extra)) errors.push(`${at}: steps[${j}].extra must be an object of the block's params.`);
      for (const key of Object.keys(s)) {
        if (!STEP_KEYS.includes(key)) errors.push(`${at}: steps[${j}] has the key "${key}"; a step has only action, description and extra.`);
      }
    });
  });
  return errors;
}
