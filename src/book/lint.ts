// The spec checker's warnings and notes: rules over a spec the validators already accept, for the mistakes that build
// and still give a wrong screen or a missing rule. They never block a build. Each rule is a row in LINTS with the
// chapter that explains it; the generated `mistakes` chapter is made from this list, and lint.test.ts holds every
// rule to a spec that fires it and a spec that does not. Rules marked "request" read the request text when it is given
// and say nothing without it.
import type { ApiSpec, Field, Resource, Transition } from "../http/spec";
import { filterMatch, filterName, HOUSE_SPEC_JSON_SCHEMA } from "../http/spec";
import { BOARD_MAX_STATES, BOARD_MIN_STATES, TOPBAR_MAX_LINKS, resolveUi, uiOptions } from "../http/ui-options";
import type { ApiModel } from "../model/api-model";
import { TITLE_NAMES } from "../model/api-model";
import { displayField, LONG_TEXT_NAMES } from "../web/render-pages";
import type { Issue, Severity } from "./issues";
import { schemaKeyPaths } from "./keys";

export type LintContext = {
  spec: ApiSpec;
  model: ApiModel;
  /** The request the spec answers, when known. */
  request?: string;
  /** The schema key paths that exist ("resources.fields.maxLength"); a rule about a key another package adds waits for it. */
  keys: ReadonlySet<string>;
};

export type LintDef = {
  code: string;
  severity: Severity;
  see: string;
  /** What it catches, in a sentence (the `mistakes` chapter). */
  about: string;
  /** What to do, in a sentence (the `mistakes` chapter). */
  fixes: string;
  /** Reads the request as well as the spec. */
  request?: true;
  /** Waits for this schema key before it fires (a rule about a feature another package ships). */
  needsKey?: string;
  /** Stops firing once this schema key exists (the feature makes the rule moot). */
  retiredByKey?: string;
  check(c: LintContext): Issue[];
};

const issue = (def: Pick<LintDef, "code" | "severity" | "see">, path: string, message: string, fix: string, extra: Partial<Issue> = {}): Issue => ({
  code: def.code,
  severity: def.severity,
  path,
  message,
  fix,
  see: def.see,
  ...extra,
});

/** `weightKg` -> ["weight", "kg"]. */
export const words = (name: string): string[] => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[\s_-]+/).filter(Boolean);
const lastWord = (name: string): string => words(name).at(-1) ?? "";
const a = (name: string): string => (/^[AEIOU]/i.test(name) ? `an ${name}` : `a ${name}`);
const isNumber = (f: Field): boolean => f.type === "number" || f.type === "integer";
const rawField = (f: Field): Record<string, unknown> => f as unknown as Record<string, unknown>;

type Located = { r: Resource; ri: number; f: Field; fi: number; path: string };
function eachField(spec: ApiSpec): Located[] {
  return spec.resources.flatMap((r, ri) => r.fields.map((f, fi) => ({ r, ri, f, fi, path: `resources[${ri}].fields[${fi}]` })));
}

// ---------- unknown keys ----------

type SchemaNode = { properties?: Record<string, SchemaNode>; items?: SchemaNode; additionalProperties?: boolean | SchemaNode };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Levenshtein distance, for did_you_mean. */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}

/** Words an agent writes for a key the spec has under another name, and what to do instead. */
const KEY_ADVICE: Record<string, string> = {
  required: "a field is required unless it has optional or default; to say a value may be left out, use optional: true",
  pattern: "there is no pattern key: use format (email or date) or values (a fixed list); anything else is a hook",
  enum: "a fixed list is values: [\"a\", \"b\"]",
  maximum: "use max",
  minimum: "use min",
  description: "there is no description key on a resource or field",
  id: "id is generated; do not declare it",
  primaryKey: "id is generated",
  relation: "a parent is a ref: refs: [{ resource, field, onDelete }]",
  relations: "a parent is a ref: refs: [{ resource, field, onDelete }]",
  validate: "limits are keys on the field (min, max, unique, values, format); the rest is a hook",
  validation: "limits are keys on the field (min, max, unique, values, format); the rest is a hook",
};

function unknownKeys(spec: unknown, keys: ReadonlySet<string>): Issue[] {
  const def = { code: "unknown_key", severity: "warning" as const, see: "keys" };
  const out: Issue[] = [];
  const walk = (value: unknown, schema: SchemaNode | undefined, path: string): void => {
    if (schema === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, schema.items, `${path}[${i}]`));
      return;
    }
    if (!isObj(value)) return;
    const props = schema.properties ?? {};
    for (const [key, v] of Object.entries(value)) {
      const child = props[key];
      if (child !== undefined) {
        walk(v, child, path ? `${path}.${key}` : key);
        continue;
      }
      if (schema.additionalProperties === false) {
        const near = Object.keys(props).filter((k) => distance(k.toLowerCase(), key.toLowerCase()) <= 2).slice(0, 3);
        const advice = KEY_ADVICE[key];
        out.push(
          issue(
            def,
            path ? `${path}.${key}` : key,
            `${path ? `${path}.${key}` : key} is not a spec key; the build ignores it.`,
            advice ?? (near.length ? `did you mean ${near.map((n) => `"${n}"`).join(" or ")}? else say the rule in a hook` : `use only the keys the book lists (book keys), or say the rule in a hook`),
            near.length ? { did_you_mean: near } : {},
          ),
        );
      } else if (isObj(schema.additionalProperties)) walk(v, schema.additionalProperties as SchemaNode, `${path}.${key}`);
    }
  };
  void keys;
  walk(spec, HOUSE_SPEC_JSON_SCHEMA as unknown as SchemaNode, "");
  return out;
}

// ---------- reading the request ----------

const sentences = (text: string): string[] => text.split(/(?<=[.!?\n])\s+/).map((s) => s.toLowerCase());
const POSITIVE_PHRASES = /more than (nothing|0|zero)|greater than (0|zero)|positive|at least one|at least 1|above zero|more than nothing|not zero|never zero/;
const POSITIVE_NAMES = new Set(["weight", "length", "width", "height", "depth", "size", "seats", "capacity", "headcount", "pieces", "duration", "distance", "volume", "passengers", "guests", "nights", "people", "persons", "days"]);

/** The `min: 0` fields where 0 is wrong: a name that can never be 0, or a request sentence that says so. */
function inclusiveZero(c: LintContext): Issue[] {
  const def = LINT_BY_CODE.inclusive_zero_bound!;
  const req = c.request ? sentences(c.request) : [];
  return eachField(c.spec).flatMap(({ r, f, path }) => {
    if (!isNumber(f) || f.min !== 0) return [];
    if (rawField(f).exclusiveMin !== undefined) return [];
    const byName = words(f.name).some((w) => POSITIVE_NAMES.has(w));
    const byRequest = req.some((s) => POSITIVE_PHRASES.test(s) && words(f.name).some((w) => w.length > 2 && s.includes(w)));
    if (!byName && !byRequest) return [];
    const fix = f.type === "integer" ? "min: 1" : "exclusiveMin: 0";
    return [issue(def, `${path}.min`, `${r.name}.${f.name}: min 0 allows 0; ${byRequest ? 'the request reads as "more than 0"' : `a ${words(f.name).join(" ")} of 0 is rarely meant`}.`, fix)];
  });
}

const STYLE_WORDS: { re: RegExp; part: "kit" | "theme" | "motion"; value: string; word: string }[] = [
  { re: /\b(mui|material[- ]?ui|material design|material)\b/i, part: "kit", value: "mui", word: "Material" },
  { re: /\b(shadcn|tailwind)\b/i, part: "kit", value: "shadcn", word: "shadcn/Tailwind" },
  { re: /\b(terminal|hacker|command[- ]line look|green on black)\b/i, part: "theme", value: "terminal", word: "terminal" },
  { re: /\b(paper|paper-like|newsprint)\b/i, part: "theme", value: "paper", word: "paper" },
  { re: /\b(ocean|nautical|sea[- ]blue)\b/i, part: "theme", value: "ocean", word: "ocean" },
  { re: /\bdark[- ]compact\b|\b(compact and dark|dark and compact)\b/i, part: "theme", value: "dark-compact", word: "dark and compact" },
  { re: /\b(no animation|without animation|no motion|calm|static)\b/i, part: "motion", value: "none", word: "no animation" },
];

const FEATURE_PHRASES: { re: RegExp; key: string; has: (s: ApiSpec) => boolean; chapter: string }[] = [
  { re: /\b(frozen|locked once|read[- ]only once|can'?t be (changed|edited) (after|once)|only while)\b/i, key: "whileParent", has: (s) => s.resources.some((r) => r.refs.some((x) => x.whileParent)), chapter: "relations" },
  { re: /\b(at least one|no more than \d+|can'?t be empty|must have (a|an|at least))\b/i, key: "guards", has: (s) => s.resources.some((r) => r.stateMachine?.transitions.some((t) => t.guards?.length)), chapter: "state-machines" },
  { re: /\b(every (night|day|hour|week)|nightly|daily|after \d+ days|overnight|each night)\b/i, key: "jobs", has: (s) => (s.jobs ?? []).length > 0, chapter: "jobs-webhooks" },
  { re: /\b(notify|tell our|let our .* know|webhook|send .* to our)\b/i, key: "webhooks", has: (s) => (s.webhooks ?? []).length > 0, chapter: "jobs-webhooks" },
  { re: /\b(only (a|the) (manager|admin|owner|staff)|only (managers|admins|staff|the owner)|belongs to the person who)\b/i, key: "permissions", has: (s) => s.resources.some((r) => r.permissions) || s.auth !== undefined, chapter: "permissions" },
  { re: /\b(times the|multiplied by|the total of|sum of|how many .* (has|have))\b/i, key: "computed", has: (s) => s.resources.some((r) => r.computed?.length || r.aggregates?.length), chapter: "computed" },
];

const usesCustomCode = (s: ApiSpec): boolean => s.resources.some((r) => r.hooks?.length || r.actions?.length || r.stateMachine?.transitions.some((t) => t.effect));

// ---------- display fields and states ----------

const NAMING_WORDS = new Set(["name", "title", "label", "subject", "reference", "code", "number"]);
const WEAK_REASON = (f: Field): string => (f.values ? "it has fixed values" : "it is long text, never shown as a column");

function reachable(r: Resource): { states: string[]; reached: Set<string>; initial: string } | undefined {
  const sm = r.stateMachine;
  const field = sm ? r.fields.find((f) => f.name === sm.field) : undefined;
  if (!sm || !field?.values || typeof field.default !== "string") return undefined;
  const reached = new Set<string>([field.default]);
  for (let moved = true; moved; ) {
    moved = false;
    for (const t of sm.transitions) if (t.from.some((s) => reached.has(s)) && !reached.has(t.to)) (reached.add(t.to), (moved = true));
  }
  return { states: field.values, reached, initial: field.default };
}

const transitionWords = (t: { name: string }): number => t.name.split("-").length;

/** The rules, in the order a report lists them. */
export const LINTS: readonly LintDef[] = [
  {
    code: "unknown_key",
    severity: "warning",
    see: "keys",
    about: "A key that is not in the spec's schema. The build ignores it silently: no validator checks for unknown keys.",
    fixes: "Take the did_you_mean key, or say the rule in a hook.",
    check: (c) => unknownKeys(c.spec, c.keys),
  },
  {
    code: "no_display_field",
    severity: "warning",
    see: "layout",
    about: "A resource with no required short text field: its rows have nothing to be named by, so headings, links and dropdowns show ids.",
    fixes: "Add a required string (name, title, reference) as the first field.",
    check(c) {
      const def = LINT_BY_CODE.no_display_field!;
      return c.model.resources.flatMap((m) => {
        const ri = c.spec.resources.findIndex((r) => r.name === m.name);
        if (displayField(m) !== null || rawField(c.spec.resources[ri] as unknown as Field).title !== undefined) return [];
        return [issue(def, `resources[${ri}]`, `${m.name} has no field that names a row, so the UI shows ids as headings and links.`, `add a required string such as "name" or "title" as the first field of ${m.name}`)];
      });
    },
  },
  {
    code: "display_field_weak",
    severity: "warning",
    see: "layout",
    about: "The generator guessed the field that names a row (no `title` in the spec) and it is long text or not named like a title, or a better name sits later in the list.",
    fixes: "Say which field names a record with `title`, or rename a long-text field that is really a title.",
    check(c) {
      const def = LINT_BY_CODE.display_field_weak!;
      return c.model.resources.flatMap((m) => {
        const ri = c.spec.resources.findIndex((r) => r.name === m.name);
        const name = displayField(m);
        if (name === null || m.titleDeclared) return [];
        const f = [...m.allFields, ...m.serverFields].find((x) => x.name === name);
        // A record number names the row but the server writes it: nothing to advise.
        if (f === undefined) return [];
        const better = m.allFields.find((x) => x.name !== name && x.type === "string" && !x.isRef && !x.values && !LONG_TEXT_NAMES.includes(x.name) && NAMING_WORDS.has(lastWord(x.name)));
        const weak = f.values !== undefined || LONG_TEXT_NAMES.includes(f.name);
        const guessed = !TITLE_NAMES.includes(name) && !NAMING_WORDS.has(lastWord(name));
        const fi = c.spec.resources[ri]!.fields.findIndex((x) => x.name === name);
        const hint = better ? `"title": "${better.name}"` : `"title": "<the field that names it>"`;
        if (weak) return [issue(def, `resources[${ri}]`, `${m.name} rows will be named by "${name}" (${WEAK_REASON(f)}).`, `set ${hint} on ${m.name}`)];
        if (better && guessed) return [issue(def, `resources[${ri}]`, `${m.name} rows will be named by "${name}", but "${better.name}" looks like the name.`, `set ${hint} on ${m.name}`)];
        return [];
      });
    },
  },
  {
    code: "inclusive_zero_bound",
    severity: "warning",
    see: "limits",
    about: "min: 0 on a measure that cannot be 0 (weight, length, seats), or where the request says \"more than nothing\". min is inclusive: 0 is accepted.",
    fixes: "integer: min: 1; number: exclusiveMin: 0.",
    request: true,
    check: inclusiveZero,
  },
  {
    code: "unbounded_number",
    severity: "warning",
    see: "limits",
    about: "A number with no lower bound whose name reads as a count, a price or a measure: it accepts negative values.",
    fixes: "Add min (or exclusiveMin).",
    check(c) {
      const def = LINT_BY_CODE.unbounded_number!;
      const MEASURE = /^(price|cost|amount|fee|quantity|qty|count|stock|weight|length|width|height|depth|size|seats|capacity|duration|distance|volume|salary|rate|days|nights|points|score|total|budget|hours|minutes|age|pieces|guests)$/;
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (!isNumber(f) || f.readOnly || f.min !== undefined || rawField(f).exclusiveMin !== undefined) return [];
        if (!words(f.name).some((w) => MEASURE.test(w))) return [];
        if (r.counters.some((k) => k.field === f.name && k.floor !== undefined)) return [];
        return [issue(def, path, `${r.name}.${f.name} accepts negative values.`, `add min (0 or 1) to ${f.name}`)];
      });
    },
  },
  {
    code: "unbounded_text",
    severity: "info",
    see: "limits",
    needsKey: "resources.fields.maxLength",
    about: "A short text field with no maxLength: a 5,000-character value is accepted and wrapped in every list.",
    fixes: "maxLength: 120 for titles, 200 for names.",
    check(c) {
      const def = LINT_BY_CODE.unbounded_text!;
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (f.type !== "string" || f.values || f.format || f.readOnly || LONG_TEXT_NAMES.includes(f.name) || rawField(f).maxLength !== undefined || f.unique) return [];
        if (!NAMING_WORDS.has(lastWord(f.name))) return [];
        return [issue(def, path, `${r.name}.${f.name} has no length limit; a 5,000-character value will be accepted and wrapped in every list.`, `maxLength: ${lastWord(f.name) === "title" ? 120 : 200}`)];
      });
    },
  },
  {
    code: "long_text_by_meaning",
    severity: "warning",
    see: "field-types",
    about: "A string named like prose (comment, details, reason, explanation, reviewNotes) that is not one of the exact names that get a text area: it renders as a one-line input and a table column.",
    fixes: "Rename it to notes or description, or keep it short.",
    check(c) {
      const def = LINT_BY_CODE.long_text_by_meaning!;
      const PROSE = new Set(["comment", "comments", "details", "reason", "note", "notes", "message", "bio", "explanation", "assessment", "remarks", "feedback", "instructions", "description", "summary", "body", "content", "text"]);
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (f.type !== "string" || f.values || f.format || LONG_TEXT_NAMES.includes(f.name)) return [];
        if (!PROSE.has(lastWord(f.name))) return [];
        return [issue(def, path, `${r.name}.${f.name} reads as long text but renders as a one-line input and a table column.`, `rename it to "notes" or "description" (only those exact names get a text area), or accept a one-line input`)];
      });
    },
  },
  {
    code: "date_without_format",
    severity: "warning",
    see: "field-types",
    about: "A string named like a date (pickupDate, dueBy, birthday) with no format: it takes any text and has no date picker.",
    fixes: 'format: "date".',
    check(c) {
      const def = LINT_BY_CODE.date_without_format!;
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (f.type !== "string" || f.format || f.values) return [];
        if (!/(Date|On|Day)$|^(dueBy|birthday|deadline|dob|date)$/.test(f.name)) return [];
        return [issue(def, path, `${r.name}.${f.name} looks like a date but takes any text.`, `format: "date" on ${f.name}`)];
      });
    },
  },
  {
    code: "email_without_format",
    severity: "warning",
    see: "field-types",
    about: "A string named email (or ...Email) with no format: it accepts anything.",
    fixes: 'format: "email".',
    check(c) {
      const def = LINT_BY_CODE.email_without_format!;
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (f.type !== "string" || f.format || f.values || !/^email$|Email$/.test(f.name)) return [];
        return [issue(def, path, `${r.name}.${f.name} looks like an email but takes any text.`, `format: "email" on ${f.name}`)];
      });
    },
  },
  {
    code: "money_as_number",
    severity: "info",
    see: "field-types",
    about: "A number named like an amount of money (price, cost, fee, salary, balance): a float loses cents and has no currency.",
    fixes: 'type: "money" with a currency; amounts are sent and answered as text ("12.50").',
    check(c) {
      const def = LINT_BY_CODE.money_as_number!;
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (f.type !== "number" || f.readOnly || !/^(price|cost|amount|fee|salary|balance|budget|fare|wage)$/.test(lastWord(f.name))) return [];
        return [issue(def, path, `${r.name}.${f.name} reads as money but is a number: a float loses cents.`, `type: "money", currency: "EUR" on ${f.name}`)];
      });
    },
  },
  {
    code: "datetime_as_string",
    severity: "info",
    see: "field-types",
    about: "A string named like a moment (startsAt, createdAt, scheduledFor, ...At): it takes any text and has no zone.",
    fixes: 'type: "datetime": a moment kept in UTC, typed in the person\'s own zone.',
    check(c) {
      const def = LINT_BY_CODE.datetime_as_string!;
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (f.type !== "string" || f.format || f.values || !/[a-z]At$|^at$/.test(f.name)) return [];
        return [issue(def, path, `${r.name}.${f.name} looks like a moment but takes any text.`, `type: "datetime" on ${f.name}`)];
      });
    },
  },
  {
    code: "url_as_string",
    severity: "info",
    see: "field-types",
    about: "A string named url, website or link (or ...Url): it takes any text and is not a link in the UI.",
    fixes: 'type: "url" (http or https, a link in lists and on the page).',
    check(c) {
      const def = LINT_BY_CODE.url_as_string!;
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (f.type !== "string" || f.format || f.values || !/^(url|website|link|homepage)$|Url$|Link$|Website$/.test(f.name)) return [];
        return [issue(def, path, `${r.name}.${f.name} looks like a web address but takes any text.`, `type: "url" on ${f.name}`)];
      });
    },
  },
  {
    code: "status_field_without_machine",
    severity: "warning",
    see: "state-machines",
    about: "A status field with fixed values that PATCH can set to anything: no transition guards it.",
    fixes: "Add a stateMachine, or take update away.",
    check(c) {
      const def = LINT_BY_CODE.status_field_without_machine!;
      return eachField(c.spec).flatMap(({ r, f, path }) => {
        if (r.stateMachine || !f.values || !/^(status|state|stage)$/.test(f.name)) return [];
        if (!r.operations.includes("update") && !r.operations.includes("replace")) return [];
        return [issue(def, path, `${r.name}.${f.name} can be set to any value by ${r.operations.includes("update") ? "PATCH" : "PUT"}; no transition guards it.`, `add a stateMachine on "${f.name}", or drop update from ${r.name}`)];
      });
    },
  },
  {
    code: "unreachable_state",
    severity: "warning",
    see: "state-machines",
    about: "A state that no chain of transitions reaches from the default.",
    fixes: "Add a transition to it, or remove it from values.",
    check(c) {
      const def = LINT_BY_CODE.unreachable_state!;
      return c.spec.resources.flatMap((r, ri) => {
        const info = reachable(r);
        if (!info) return [];
        return info.states.filter((s) => !info.reached.has(s)).map((s) => issue(def, `resources[${ri}].stateMachine`, `${r.name}: state "${s}" can never be reached.`, `add a transition to "${s}", or remove it from the values of ${r.stateMachine!.field}`));
      });
    },
  },
  {
    code: "transition_label_missing",
    severity: "info",
    see: "copy",
    about: "A button named by three or more dashed words and no label: the name is spelled out as the button text.",
    fixes: "label: a short phrase a user would say.",
    check(c) {
      const def = LINT_BY_CODE.transition_label_missing!;
      const labelOf = (name: string): string => name.replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase());
      return c.spec.resources.flatMap((r, ri) => [
        ...(r.stateMachine?.transitions ?? []).flatMap((t: Transition, ti) => (t.label === undefined && transitionWords(t) >= 3 ? [issue(def, `resources[${ri}].stateMachine.transitions[${ti}]`, `${r.name}: the "${t.name}" button will read "${labelOf(t.name)}".`, `label: a short phrase such as "Mark as paid"`)] : [])),
        ...(r.actions ?? []).flatMap((a, ai) => (a.label === undefined && transitionWords(a) >= 3 ? [issue(def, `resources[${ri}].actions[${ai}]`, `${r.name}: the "${a.name}" button will read "${labelOf(a.name)}".`, `label: a short phrase`)] : [])),
      ]);
    },
  },
  {
    code: "guard_message_missing",
    severity: "warning",
    see: "copy",
    about: "A guard with no message: a refused move answers a generic 409 the user cannot act on.",
    fixes: "message: a sentence the user reads (\"Add at least one item first.\").",
    check(c) {
      const def = LINT_BY_CODE.guard_message_missing!;
      return c.spec.resources.flatMap((r, ri) =>
        (r.stateMachine?.transitions ?? []).flatMap((t, ti) =>
          (t.guards ?? []).flatMap((g, gi) => (g.message === undefined ? [issue(def, `resources[${ri}].stateMachine.transitions[${ti}].guards[${gi}]`, `${r.name}.${t.name}: a refused move answers a generic 409.`, `message: a sentence the user reads, such as "Add at least one ${g.children} first."`)] : [])),
        ),
      );
    },
  },
  {
    code: "cascade_unannounced",
    severity: "info",
    see: "copy",
    retiredByKey: "resources.title",
    about: "onDelete: cascade, and the delete dialog does not say that the children go too.",
    fixes: "Use restrict, or accept it. The delete dialog names the consequence.",
    check(c) {
      const def = LINT_BY_CODE.cascade_unannounced!;
      return c.spec.resources.flatMap((r, ri) =>
        r.refs.flatMap((x, xi) => (x.onDelete === "cascade" ? [issue(def, `resources[${ri}].refs[${xi}]`, `Deleting ${a(x.resource)} silently deletes its ${r.name} rows.`, `use "restrict" if a ${x.resource} should not be deletable while it has ${r.name} rows`)] : [])),
      );
    },
  },
  {
    code: "ref_parent_unlisted",
    severity: "warning",
    see: "relations",
    about: "A ref to a parent that has no list operation: the child's form takes a raw id instead of a picker.",
    fixes: "Add list to the parent's operations.",
    check(c) {
      const def = LINT_BY_CODE.ref_parent_unlisted!;
      return c.spec.resources.flatMap((r, ri) =>
        r.refs.flatMap((x, xi) => {
          const parent = c.spec.resources.find((p) => p.name === x.resource);
          return parent && !parent.operations.includes("list") ? [issue(def, `resources[${ri}].refs[${xi}]`, `${r.name}.${x.field} is a raw id input: ${parent.name} has no list to pick from.`, `add "list" to ${parent.name}'s operations`)] : [];
        }),
      );
    },
  },
  {
    code: "filter_free_text",
    severity: "warning",
    see: "resources",
    about: "A filter on free text: filters match the whole value exactly, so it finds nothing unless the user types all of it.",
    fixes: "Filter on fixed values, refs, booleans and dates.",
    check(c) {
      const def = LINT_BY_CODE.filter_free_text!;
      const IDENT = /(code|sku|reference|ref|number|slug|isbn|key|tag|category|kind|type|status|state|country|currency|region|department|team|genre|language)$/i;
      return c.spec.resources.flatMap((r, ri) =>
        r.filters.flatMap((entry, qi) => {
          const q = filterName(entry);
          const f = r.fields.find((x) => x.name === q);
          if (filterMatch(entry) !== "exact" || !f || f.type !== "string" || f.values || f.format || IDENT.test(f.name)) return [];
          return [issue(def, `resources[${ri}].filters[${qi}]`, `${r.name}: filter "${q}" matches the whole value exactly.`, `filter on a field with values, a ref, a boolean or a date; for free text use { "field": "${q}", "match": "contains" } or search, and drop "${q}" from the exact filters`)];
        }),
      );
    },
  },
  {
    code: "filter_exact_ordered",
    severity: "warning",
    see: "filters",
    about: "An exact filter on a number or a date: nobody types the one price or day that matches, they want between two.",
    fixes: 'Use { "field": "...", "match": "range" } for ?fMin and ?fMax.',
    check(c) {
      const def = LINT_BY_CODE.filter_exact_ordered!;
      return c.spec.resources.flatMap((r, ri) =>
        r.filters.flatMap((entry, qi) => {
          const q = filterName(entry);
          const f = r.fields.find((x) => x.name === q);
          if (filterMatch(entry) !== "exact" || !f || !(f.type === "number" || f.type === "integer" || f.format === "date")) return [];
          return [issue(def, `resources[${ri}].filters[${qi}]`, `${r.name}: filter "${q}" matches one exact ${f.format === "date" ? "date" : "number"}.`, `use { "field": "${q}", "match": "range" } so a caller can ask for from and to`)];
        }),
      );
    },
  },
  {
    code: "link_not_filtered",
    severity: "warning",
    see: "relations",
    about: "A many-to-many link whose ids cannot be filtered by: the list has no way to ask for the rows of one tag.",
    fixes: "List the link's field in filters.",
    check(c) {
      const def = LINT_BY_CODE.link_not_filtered!;
      return c.spec.resources.flatMap((r, ri) =>
        r.operations.includes("list") ? (r.links ?? []).flatMap((l, li) => (r.filters.some((e) => filterName(e) === l.field) ? [] : [issue(def, `resources[${ri}].links[${li}]`, `${r.name}: the ${l.field} of its links cannot be filtered by.`, `add "${l.field}" to ${r.name}.filters, so the list can show the rows of one ${l.resource}`)])) : [],
      );
    },
  },
  {
    code: "writes_open_with_auth",
    severity: "warning",
    see: "permissions",
    about: "The spec declares auth, but a resource that can be written has no permissions: anyone, signed in or not, can change it.",
    fixes: "Add permissions for the writes.",
    check(c) {
      const def = LINT_BY_CODE.writes_open_with_auth!;
      if (c.spec.auth === undefined) return [];
      return c.spec.resources.flatMap((r, ri) =>
        r.permissions === undefined && r.operations.some((o) => o === "create" || o === "update" || o === "replace" || o === "delete") ? [issue(def, `resources[${ri}]`, `${r.name} can be changed by anyone, signed in or not.`, `add permissions to ${r.name}, e.g. { "create": ["user"], "update": ["user"], "delete": ["user"] }`)] : [],
      );
    },
  },
  {
    code: "role_unused",
    severity: "info",
    see: "permissions",
    about: "A role in auth.roles that no rule names.",
    fixes: "Name it in a rule, or drop it.",
    check(c) {
      const def = LINT_BY_CODE.role_unused!;
      const used = new Set<string>();
      for (const r of c.spec.resources) {
        const p = r.permissions;
        if (!p) continue;
        for (const rule of [p.create, p.read, p.update, p.delete, ...Object.values(p.actions ?? {})]) for (const w of rule ?? []) used.add(w);
      }
      return (c.spec.auth?.roles ?? []).flatMap((role, i) => (used.has(role) ? [] : [issue(def, `auth.roles[${i}]`, `Role "${role}" is allowed nothing beyond what "user" is.`, `name "${role}" in a permissions rule, or drop it`)]));
    },
  },
  {
    code: "workspace_writes_open",
    severity: "info",
    see: "workspaces",
    about: "The spec has auth.workspaces, and a resource that can be deleted has no delete rule: every member of a workspace, whatever their role there, may delete its rows.",
    fixes: "Add permissions.delete, e.g. [\"admin\"]: in a workspace the role is the person's role in the open workspace.",
    check(c) {
      const def = LINT_BY_CODE.workspace_writes_open!;
      if (c.spec.auth?.workspaces !== true) return [];
      return c.spec.resources.flatMap((r, ri) =>
        r.operations.includes("delete") && (r.permissions?.delete === undefined) ? [issue(def, `resources[${ri}]`, `Any member of a workspace may delete a ${r.name}, whatever their role there.`, `add "permissions": { "delete": ["admin"] } to ${r.name} if only workspace admins should`)] : [],
      );
    },
  },
  {
    code: "transition_rule_implicit",
    severity: "info",
    see: "permissions",
    about: "permissions is set, and a transition, action or counter without its own rule falls back to the update rule, which is open (no update rule) or owner-only.",
    fixes: "Add permissions.actions.<name>.",
    check(c) {
      const def = LINT_BY_CODE.transition_rule_implicit!;
      return c.spec.resources.flatMap((r, ri) => {
        const p = r.permissions;
        if (!p) return [];
        const update = p.update;
        const loose = update === undefined || (update.length === 1 && update[0] === "owner");
        if (!loose) return [];
        const names = [...(r.stateMachine?.transitions.map((t) => t.name) ?? []), ...(r.actions ?? []).map((a) => a.name), ...r.counters.map((k) => k.action)];
        return names.filter((n) => p.actions?.[n] === undefined).map((n) => issue(def, `resources[${ri}].permissions.actions`, `${r.name}.${n} falls back to the update rule (${update ? `["${update.join('", "')}"]` : "open to anyone"}).`, `add permissions.actions.${n}`));
      });
    },
  },
  {
    code: "hook_overrides_default",
    severity: "warning",
    see: "hooks",
    retiredByKey: "resources.hookSets",
    about: "A beforeCreate or beforeUpdate hook on a resource with a server-set field or a status: the generated tests expect the default after create, and a hook that changes it fails the gate.",
    fixes: "Set it through a transition effect, or declare what the hook sets.",
    check(c) {
      const def = LINT_BY_CODE.hook_overrides_default!;
      return c.spec.resources.flatMap((r, ri) => {
        const hooks = (r.hooks ?? []).filter((h) => h === "beforeCreate" || h === "beforeUpdate");
        const guarded = r.fields.filter((f) => f.readOnly || f.name === r.stateMachine?.field);
        if (!hooks.length || !guarded.length) return [];
        const f = guarded[0]!;
        return [issue(def, `resources[${ri}].hooks`, `${r.name}: the generated tests expect ${f.name} = ${JSON.stringify(f.default)} after create; a hook that changes it fails them.`, `change ${f.name} in a transition effect, not in ${hooks[0]}`)];
      });
    },
  },
  {
    code: "hook_does_what_a_key_does",
    severity: "info",
    see: "hooks",
    request: true,
    about: "The request describes a rule a spec key already says (a freeze, a minimum count, a timer, a notice, an owner, a total), and the spec uses a hook or has no such key.",
    fixes: "Use the key.",
    check(c) {
      const def = LINT_BY_CODE.hook_does_what_a_key_does!;
      if (!c.request || !usesCustomCode(c.spec)) return [];
      return FEATURE_PHRASES.flatMap((p) => {
        const m = p.re.exec(c.request!);
        return m && !p.has(c.spec) ? [issue(def, "", `"${m[0]}" is a spec key (${p.key}); a hook is code you must write and test.`, `use ${p.key} (book ${p.chapter})`)] : [];
      });
    },
  },
  {
    code: "request_style_ignored",
    severity: "warning",
    see: "style",
    request: true,
    about: "The request names a UI kit, theme or motion level and the spec's ui does not set it.",
    fixes: "Set ui.kit, ui.theme or ui.motion as the style chapter's table says.",
    check(c) {
      const def = LINT_BY_CODE.request_style_ignored!;
      if (!c.request) return [];
      const ui = (c.spec.ui ?? {}) as Record<string, string | undefined>;
      const asked = new Set<string>();
      return STYLE_WORDS.flatMap((w) => {
        if (!w.re.test(c.request!) || asked.has(w.part)) return [];
        if (ui[w.part] === w.value) return [];
        if (w.part === "theme" && ui.theme && ui.theme !== "default") return [];
        asked.add(w.part);
        return [issue(def, "ui", `The request asks for "${w.word}"; ui.${w.part} is ${ui[w.part] ? JSON.stringify(ui[w.part]) : "not set"}.`, `"ui": { "${w.part}": "${w.value}" }`)];
      });
    },
  },
  {
    code: "too_many_columns",
    severity: "info",
    see: "layout",
    about: "More than ten fields that become list columns: the table scrolls sideways on a phone.",
    fixes: "Move notes-like fields to a long-text name (notes, description) or split the resource.",
    check(c) {
      const def = LINT_BY_CODE.too_many_columns!;
      return c.model.resources.flatMap((m) => {
        const ri = c.spec.resources.findIndex((r) => r.name === m.name);
        const n = [...m.allFields, ...m.serverFields].filter((f) => !(f.type === "string" && LONG_TEXT_NAMES.includes(f.name))).length + m.aggs.length;
        return n > 10 ? [issue(def, `resources[${ri}]`, `${m.name}: ${n} columns will scroll sideways on a phone.`, `move prose fields to notes or description (no column), or split ${m.name}`)] : [];
      });
    },
  },
  {
    code: "board_state_count",
    severity: "info",
    see: "layout",
    about: "A resource asked to be a board has fewer than 3 or more than 7 states: two columns are a toggle, and more than seven scroll sideways.",
    fixes: "Keep ui.view \"table\" (the default) for such a machine, or make the machine 3 to 7 states.",
    check(c) {
      const def = LINT_BY_CODE.board_state_count!;
      return c.spec.resources.flatMap((r, ri) => {
        const n = r.stateMachine ? (c.model.resources.find((m) => m.name === r.name)?.sm?.states.length ?? 0) : 0;
        if (r.ui?.view !== "board" || (n >= BOARD_MIN_STATES && n <= BOARD_MAX_STATES)) return [];
        return [issue(def, `resources[${ri}].ui.view`, `${r.name} has ${n} states: a board of ${n} columns ${n < BOARD_MIN_STATES ? "is a toggle, not a board" : "scrolls sideways even on a desktop"}.`, `leave ${r.name}.ui.view out (a table), or change its states to ${BOARD_MIN_STATES} to ${BOARD_MAX_STATES}`)];
      });
    },
  },
  {
    code: "topbar_many_links",
    severity: "info",
    see: "layout",
    about: "The top bar layout with more than four resources that have a list: the links wrap onto a second row.",
    fixes: "Use ui.layout \"sidebar\", or leave it \"auto\".",
    check(c) {
      const def = LINT_BY_CODE.topbar_many_links!;
      const listed = c.spec.resources.filter((r) => r.operations.includes("list")).length;
      return c.spec.ui?.layout === "topbar" && listed > TOPBAR_MAX_LINKS ? [issue(def, "ui.layout", `The top bar has ${listed} links (${TOPBAR_MAX_LINKS} fit on one row).`, `"ui": { "layout": "auto" }`)] : [];
    },
  },
  {
    code: "request_layout_ignored",
    severity: "warning",
    see: "layout",
    request: true,
    about: "The request asks for a board, an overview or a top menu and the spec's ui does not give it.",
    fixes: "Set resource.ui.view \"board\", ui.home \"dashboard\" or ui.layout \"topbar\" as the layout chapter says.",
    check(c) {
      const def = LINT_BY_CODE.request_layout_ignored!;
      if (!c.request) return [];
      const resolved = resolveUi(uiOptions(c.spec.ui), c.model);
      const out: Issue[] = [];
      if (/\b(kanban|board|columns? (for|per|by) (each )?(status|state))\b/i.test(c.request) && !c.spec.resources.some((r) => r.ui?.view === "board")) {
        out.push(issue(def, "resources", `The request asks for a board; no resource has ui.view "board".`, `on the resource with the state machine: "ui": { "view": "board" }`));
      }
      if (/\b(dashboard|overview|at a glance|home page with (counts|totals))\b/i.test(c.request) && resolved.home !== "dashboard") {
        out.push(issue(def, "ui.home", `The request asks for an overview; the home page is the first list.`, `"ui": { "home": "dashboard" }`));
      }
      if (/\b(top bar|topbar|menu (across|along|at) the top|navigation (across|along|at) the top)\b/i.test(c.request) && resolved.layout !== "topbar") {
        out.push(issue(def, "ui.layout", `The request asks for a menu across the top; the layout is the side panel.`, `"ui": { "layout": "topbar" }`));
      }
      return out;
    },
  },
  {
    code: "rule_in_words_not_in_spec",
    severity: "info",
    see: "business-rules",
    request: true,
    about: "The request describes a rule between rows (a double booking, a name that is taken, a reference number, archive and restore, \"my\" rows, a limit from the parent, a reading that may not go down) and the spec has no key for it.",
    fixes: "Use unique, noOverlap, number, archive, user, capacity or monotonic (book business-rules).",
    check(c) {
      const def = LINT_BY_CODE.rule_in_words_not_in_spec!;
      if (!c.request) return [];
      const rs = c.spec.resources as unknown as Record<string, unknown>[];
      const any = (key: string): boolean => rs.some((r) => r[key] !== undefined);
      const phrases: { re: RegExp; key: string; has: boolean }[] = [
        { re: /\b(double[- ]?book\w*|overlap\w*|clash\w*|at the same time|same (room|slot|time) twice)\b/i, key: "noOverlap", has: any("noOverlap") },
        { re: /\b(already exists|no duplicates?|not twice|only one \w+ per|one \w+ per|same name twice|different (spelling|case)|regardless of case|ignoring case)\b/i, key: "unique", has: any("unique") || rs.some((r) => (r.fields as Record<string, unknown>[]).some((f) => f.unique === true)) },
        { re: /\b(reference number|record number|ticket number|case number|numbered like|looks like [A-Z]{2,4}-)\b/i, key: "number", has: any("number") },
        { re: /\b(archive[ds]?|restore[ds]?|soft[- ]delete|don'?t (really )?delete|never delete)\b/i, key: "archive", has: any("archive") },
        { re: /\b(assigned to me|my (tickets|tasks|items|cases|bookings|requests)|mine|assignee)\b/i, key: "user", has: rs.some((r) => (r.fields as Record<string, unknown>[]).some((f) => f.user === true)) },
        { re: /\b(fully booked|is full|seats left|places left|at most \d+ per|no more than the (capacity|seats|places)|hours in total|budget of)\b/i, key: "capacity", has: any("capacity") },
        { re: /\b(odometer|meter reading|may not go (down|below)|never (go )?(down|decrease)|cumulative|can'?t be lower than the (last|previous))\b/i, key: "monotonic", has: any("monotonic") },
      ];
      return phrases.flatMap((p) => {
        const m = p.re.exec(c.request!);
        return m && !p.has ? [issue(def, "", `"${m[0]}" is a rule between rows; the spec has no ${p.key} for it.`, `use ${p.key} (book business-rules)`)] : [];
      });
    },
  },
  {
    code: "no_checks_for_rules",
    severity: "info",
    see: "checks",
    about: "The spec has hooks, guards or permissions that only code enforces, and no checks to prove them.",
    fixes: "recipe/self-checks.",
    check(c) {
      const def = LINT_BY_CODE.no_checks_for_rules!;
      if ((c.spec.checks ?? []).length) return [];
      const rules = usesCustomCode(c.spec) || c.spec.resources.some((r) => r.permissions || r.stateMachine?.transitions.some((t) => t.guards?.length));
      return rules ? [issue(def, "checks", "Rules that only code enforces have no check that proves them.", "add a check that walks the rule (book recipe/self-checks)")] : [];
    },
  },
];

const LINT_BY_CODE: Record<string, LintDef> = Object.fromEntries(LINTS.map((l) => [l.code, l]));

/** The rules that apply to the schema as it is now: those about a key another package adds wait for it, those the feature makes moot are retired. */
export function activeLints(keys: ReadonlySet<string> = schemaKeyPaths()): LintDef[] {
  return LINTS.filter((l) => (l.needsKey === undefined || keys.has(l.needsKey)) && (l.retiredByKey === undefined || !keys.has(l.retiredByKey)));
}

/** Runs every lint that applies to the schema as it is now, then sorts warnings before info, each in rule order. */
export function runLints(c: Omit<LintContext, "keys"> & { keys?: ReadonlySet<string> }): Issue[] {
  const keys = c.keys ?? schemaKeyPaths();
  const ctx: LintContext = { ...c, keys };
  const active = activeLints(keys);
  const out = active.flatMap((l) => l.check(ctx));
  const rank = { error: 0, warning: 1, info: 2 } as const;
  return out.map((v, i) => ({ v, i })).sort((a, b) => rank[a.v.severity] - rank[b.v.severity] || a.i - b.i).map((x) => x.v);
}
