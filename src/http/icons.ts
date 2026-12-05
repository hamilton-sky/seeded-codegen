// The icons a spec may name: every icon of the Lucide release the generated apps pin (web-ui/lucide-icons.json, written
// by scripts/lucide-icons.mjs), checked where the spec names one: a resource's `ui.icon` (its navigation link and empty
// list), a custom action's `icon` and a transition's `icon` (their buttons). Spec side: imports nothing from src/web/.
// One of HOUSE_VALIDATORS (src/http/spec.ts). Tolerates any shape (a message, never a crash).
import { readFileSync } from "node:fs";
import { repoAsset } from "../shared/assets";
import type { ApiSpec } from "./spec";

type LucideList = { package: string; version: string; license: string; names: string[] };

let cached: LucideList | undefined;

/** The pinned Lucide release and its icon names (kebab-case, aliases included). */
export function lucideIcons(): LucideList {
  cached ??= JSON.parse(readFileSync(repoAsset("web-ui", "lucide-icons.json"), "utf8")) as LucideList;
  return cached;
}

let names: ReadonlySet<string> | undefined;

/** Whether `name` is an icon of the pinned Lucide release. */
export function isIconName(name: string): boolean {
  names ??= new Set(lucideIcons().names);
  return names.has(name);
}

/** Levenshtein distance. */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}

/**
 * Up to three real icon names close to `name`: those that contain it or that it contains as a word ("cart" ->
 * "shopping-cart"), then the nearest by spelling.
 */
export function iconSuggestions(name: string): string[] {
  const all = lucideIcons().names;
  const words = (n: string): string[] => n.split("-");
  const byWord = all.filter((n) => words(n).includes(name) || words(name).includes(n)).sort((a, b) => a.length - b.length);
  const near = all
    .map((n) => ({ n, d: distance(name, n) }))
    .filter(({ d }) => d <= Math.max(2, Math.floor(name.length / 3)))
    .sort((a, b) => a.d - b.d || a.n.localeCompare(b.n))
    .map(({ n }) => n);
  return [...new Set([...near.slice(0, 2), ...byWord, ...near])].slice(0, 3);
}

/** The message for one `icon` value at `at` ("Order.ui.icon"), or none when it is a known name. */
export function iconError(at: string, value: unknown): string[] {
  if (typeof value !== "string" || value === "") return [`${at} must be the name of a Lucide icon, like "calendar" or "shopping-cart".`];
  if (isIconName(value)) return [];
  const near = iconSuggestions(value);
  return [`${at}: "${value}" is not a Lucide icon (lucide-react ${lucideIcons().version}).${near.length ? ` Did you mean ${near.map((n) => `"${n}"`).join(", ")}?` : ""} Names are kebab-case, as on lucide.dev/icons.`];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Every `icon` the spec names, checked against the pinned Lucide release. */
export function iconErrors(spec: ApiSpec): string[] {
  const errors: string[] = [];
  for (const r of Array.isArray(spec.resources) ? spec.resources : []) {
    if (!isObject(r)) continue;
    const raw = r as unknown as Record<string, unknown>;
    const name = typeof raw.name === "string" ? raw.name : "resource";
    if (isObject(raw.ui) && raw.ui.icon !== undefined) errors.push(...iconError(`${name}.ui.icon`, raw.ui.icon));
    if (Array.isArray(raw.actions))
      for (const a of raw.actions) if (isObject(a) && a.icon !== undefined) errors.push(...iconError(`${name}: action "${String(a.name)}".icon`, a.icon));
    const sm = isObject(raw.stateMachine) ? raw.stateMachine : undefined;
    if (sm && Array.isArray(sm.transitions))
      sm.transitions.forEach((t, i) => {
        if (isObject(t) && t.icon !== undefined) errors.push(...iconError(`${name}.stateMachine.transitions[${i}].icon`, t.icon));
      });
  }
  return errors;
}
