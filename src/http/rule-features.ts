// Which of the data rules (src/http/validate-rules.ts) a spec uses, by feature name (src/model/features.ts). Imports
// nothing, so src/http/business.ts can call it without a cycle. Tolerates any shape.
import type { ApiSpec } from "./spec";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function ruleFeatures(spec: ApiSpec): string[] {
  const used = new Set<string>();
  for (const r of Array.isArray(spec.resources) ? spec.resources : []) {
    if (!isObject(r)) continue;
    const raw = r as unknown as Record<string, unknown>;
    if (Array.isArray(raw.unique) && raw.unique.length > 0) used.add("uniqueRules");
    if (raw.noOverlap !== undefined) used.add("noOverlap");
    if (raw.number !== undefined) used.add("number");
    if (raw.archive === true) used.add("archive");
    if (Array.isArray(raw.capacity) && raw.capacity.length > 0) used.add("capacity");
    if (Array.isArray(raw.monotonic) && raw.monotonic.length > 0) used.add("monotonic");
    for (const f of Array.isArray(r.fields) ? r.fields : []) {
      if (!isObject(f)) continue;
      if (f.ignoreCase === true && f.unique === true) used.add("uniqueRules");
      if (f.user === true) used.add("userFields");
    }
  }
  return [...used].sort();
}
