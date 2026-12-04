// Who can fix a finish-gate failure (implementation-plan WP2.1, "Classify"). Pure functions: probe violations and
// workflow results in, Failures out, so the table is tested without a browser.
//
//   spec       a change to the spec fixes it: a record with no human heading (give the resource a `title`), text that
//              overflows because its field has no `maxLength` (bound it).
//   generator  no spec change can: a nav landmark missing, overflow on a field that is already bounded, a smoke
//              workflow that fails, pages that could not be captured. The kit or generator has a bug.
//   custom     a failure inside a custom action, the person's code.
//
// The generator and custom failures are reported and never sent to the spec agent.
import { LONG_TEXT_LENGTH } from "../web/samples";
import type { Failure, FailureKind } from "./report";

/** One layout-probe violation, as trial/screenshots.py --probes writes it (assets/layout-probes.js's, plus where it was seen). */
export interface ProbeViolation {
  rule: string;
  selector?: string;
  text?: string;
  rect?: unknown;
  detail?: string;
  page?: string;
  resource?: string;
  cell?: string;
  mode?: string;
  viewport?: string;
  png?: string;
}

/** What classify may know about the app: the long sample rows of ui-pages.json, and optionally the spec itself. */
export interface ClassifyContext {
  samples?: { resource: string; body: Record<string, unknown> }[];
  spec?: {
    resources?: { name?: string; path?: string; title?: string | string[]; fields?: { name: string; maxLength?: number }[] }[];
  };
}

/** The book chapters that say how to name a record (`title`) and how to bound a field (`maxLength`). */
export const CHAPTER_TITLE = "layout";
export const CHAPTER_LIMITS = "limits";

type Fix = "title" | "bound" | null;
/** Per rule: the failure kind it is reported as, and the spec change that can fix it (null: none can). */
export const PROBE_RULES: Readonly<Record<string, { kind: FailureKind; fix: Fix }>> = {
  "heading-uuid": { kind: "probe", fix: "title" },
  "page-hscroll": { kind: "probe", fix: "bound" },
  offscreen: { kind: "probe", fix: "bound" },
  "box-overflow": { kind: "probe", fix: "bound" },
  "clipped-text": { kind: "probe", fix: "bound" },
  "table-cell": { kind: "probe", fix: "bound" },
  "heading-lines": { kind: "probe", fix: "bound" },
  overlap: { kind: "probe", fix: null },
  "target-size": { kind: "probe", fix: null },
  "target-unreachable": { kind: "probe", fix: null },
  "dialog-fits": { kind: "probe", fix: null },
  "phone-nav": { kind: "probe", fix: null },
  "no-permanent-drawer-on-phone": { kind: "probe", fix: null },
  "nav-landmark": { kind: "a11y", fix: null },
  "nav-link-name": { kind: "a11y", fix: null },
};

const stringsOf = (body: Record<string, unknown>): [string, string][] =>
  Object.entries(body).filter((e): e is [string, string] => typeof e[1] === "string");

/** The sample field whose value the violation's text is a piece of (or contains), when it can be told. */
function fieldOf(v: ProbeViolation, ctx: ClassifyContext): { field: string; value: string } | null {
  const text = (v.text ?? "").trim();
  if (text.length < 8) return null;
  const head = text.slice(0, 24);
  for (const s of ctx.samples ?? []) {
    if (s.resource !== v.resource) continue;
    for (const [field, value] of stringsOf(s.body)) {
      if (value.length >= LONG_TEXT_LENGTH - 80 && (value.includes(head) || text.includes(value.slice(0, 24)))) return { field, value };
    }
  }
  return null;
}

const resourceOf = (v: ProbeViolation, ctx: ClassifyContext) => ctx.spec?.resources?.find((r) => r.path === v.resource);

/** Whether the field the violation shows has no `maxLength`: from the spec when it is known, else from the sample's length. */
function unbounded(field: string, value: string, v: ProbeViolation, ctx: ClassifyContext): boolean {
  const res = resourceOf(v, ctx);
  const f = res?.fields?.find((x) => x.name === field);
  if (f) return f.maxLength === undefined;
  return value.length >= LONG_TEXT_LENGTH;
}

interface Verdict { owner: Failure["owner"]; kind: FailureKind; hint?: string; chapter?: string; group: string }

/** The owner of one probe violation, with the hint a spec-owned one carries. */
export function classifyProbe(v: ProbeViolation, ctx: ClassifyContext = {}): Verdict {
  const rule = PROBE_RULES[v.rule] ?? { kind: "probe" as const, fix: null };
  const generator = (): Verdict => ({ owner: "generator", kind: rule.kind, group: `${v.rule}|${v.resource ?? v.page ?? ""}` });
  const resource = v.resource ?? "the resource";
  if (rule.fix === "title") {
    const has = resourceOf(v, ctx)?.title;
    if (has !== undefined && has.length > 0) return generator();
    return {
      owner: "spec", kind: rule.kind, chapter: CHAPTER_TITLE, group: `${v.rule}|${v.resource ?? v.page ?? ""}`,
      hint: `The heading of \`${resource}\` is an id. Give the resource a \`title\` (one to three of its field names, for example "title": "name") or add a required text field called name or title, so every record has a human heading.`,
    };
  }
  if (rule.fix === "bound") {
    const found = fieldOf(v, ctx);
    if (found && unbounded(found.field, found.value, v, ctx)) {
      return {
        owner: "spec", kind: rule.kind, chapter: CHAPTER_LIMITS, group: `${v.rule}|${v.resource ?? v.page ?? ""}|${found.field}`,
        hint: `The text of \`${resource}.${found.field}\` has no \`maxLength\`, so a long value overflows the page. Set \`maxLength\` on it to a real limit for this data, or give the resource a \`title\` so the long text is not its heading.`,
      };
    }
  }
  return generator();
}

const cellOf = (v: ProbeViolation): string => [v.cell, v.viewport, v.mode].filter(Boolean).join(" ");

/**
 * The failures for a set of violations: one per (owner, rule, resource, field), worst cell first. A group carries how many
 * violations and cells it stands for, and the PNG of its first (phone first: the narrowest cell shows the most; the caller makes `png` a full path).
 */
export function classifyProbes(violations: readonly ProbeViolation[], ctx: ClassifyContext = {}): Failure[] {
  const groups = new Map<string, { verdict: Verdict; items: ProbeViolation[] }>();
  for (const v of violations) {
    const verdict = classifyProbe(v, ctx);
    const key = `${verdict.owner}|${verdict.group}`;
    const g = groups.get(key) ?? { verdict, items: [] };
    g.items.push(v);
    groups.set(key, g);
  }
  const out: Failure[] = [];
  for (const { verdict, items } of groups.values()) {
    const first = [...items].sort((a, b) => Number(b.viewport === "phone") - Number(a.viewport === "phone"))[0]!;
    const cells = new Set(items.map(cellOf));
    const pages = [...new Set(items.map((i) => i.page).filter(Boolean))] as string[];
    const detail = (first.detail ?? "").trim();
    const seen = first.text ? `. Seen: "${first.text.slice(0, 80)}"` : "";
    const f: Failure = {
      kind: verdict.kind,
      owner: verdict.owner,
      message: `${first.rule}: ${detail || "(no detail)"}${seen}${pages.length > 1 ? ` (pages: ${pages.join(", ")})` : ""}${cells.size > 1 ? ` (in ${cells.size} cells, ${items.length} times)` : ""}`,
    };
    if (first.page) f.page = first.page;
    if (cellOf(first)) f.cell = cellOf(first);
    if (verdict.hint) f.hint = verdict.hint;
    if (verdict.hint && verdict.chapter) f.chapter = verdict.chapter;
    if (first.png) f.screenshot = first.png;
    out.push(f);
  }
  const rank = (f: Failure) => (f.owner === "spec" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}

/** One workflow that did not pass: which role it has in the app, and the first step that did not. */
export interface WorkflowFailure {
  /** `smoke`: the generated smoke workflow; `check`: a spec `checks` workflow. */
  role: "smoke" | "check";
  stem: string;
  /** The site's name: its generic custom-action block is `<site>_action`. */
  site: string;
  step?: { index: number; description: string; action: string; error?: string | null };
  /** The runner's own one-line reason, when there is no step. */
  why?: string;
}

/**
 * A smoke workflow that fails is the generator's (nothing the spec says is in it); a check that fails is the
 * spec's (the agent wrote it) unless the failing step is the custom-action block, which is the person's code.
 */
export function classifyWorkflow(w: WorkflowFailure): Failure {
  const s = w.step;
  const where = s ? `step ${s.index} "${s.description}" (${s.action})${s.error ? `: ${s.error.split("\n")[0]!.slice(0, 300)}` : ""}` : w.why ?? "it did not pass";
  const custom = s !== undefined && s.action === `${w.site}_action`;
  const f: Failure = {
    kind: w.role === "check" ? "check" : "workflow",
    owner: custom ? "custom" : w.role === "check" ? "spec" : "generator",
    message: `${w.role === "check" ? "check" : "smoke workflow"} ${w.stem} failed at ${where}`,
  };
  if (s) f.step = `${s.index} "${s.description}" (${s.action})`;
  if (f.owner === "spec") {
    f.hint = "Fix the check, or the spec rule it proves: read the failing step's error, then correct the step's `extra`, the expected text or status, or the rule the app enforces.";
    f.chapter = "checks";
  }
  return f;
}
