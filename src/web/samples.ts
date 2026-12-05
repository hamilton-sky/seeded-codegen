// ui-pages.json (spec.md § Interfaces): every page URL pattern of a --ui app, and one valid sample body per
// resource (parents first, ref fields named in `refs` and filled with the parent's id by whoever creates the row).
// `samples` are ordinary rows; `longSamples` are the same rows with deliberately long text and big numbers
// (the "long" profile), which trial/screenshots.py --profile long creates after the ordinary ones, so a list shows a
// short row and a long one and the detail, edit and delete pages open the long one.
// The screenshots read it; ticket 04's smoke workflow reuses sampleBody.
import type { ApiModel, ModelResource, ModelField, ModelTransition } from "../model/api-model";
import { kindOf, type SampleValue } from "../model/field-kinds";
import { isFileField, SAMPLE_FILES, sampleTypeOf } from "../model/files";
import { decimalOf, minorOf } from "../model/formats";
import { scaleFor } from "../model/kinds/money";
import type { HomeId } from "../http/ui-options";
import { boardable, editMethod, tabsOf } from "./render-pages";

export type UiPage = { resource: string; page: "list" | "new" | "new-invalid" | "detail" | "edit" | "delete" | "home" | "board" | "sheet" | "tab" | "sign-in"; url: string };
export type Sample = {
  resource: string;
  body: Record<string, SampleValue>;
  refs: Record<string, string>;
  moves?: Move[];
  /** The file and image fields: whoever creates the row uploads each file (POST /files) and puts its id in `body` first. */
  files?: Record<string, SampleFile>;
};
/** A small valid file to upload for a file field: its name, type and bytes (base64). */
export type SampleFile = { name: string; type: string; base64: string };
/** Before a sample is created: POST /<resource>/<the parent sample's id>/<transition>, in order. */
export type Move = { resource: string; transition: string };
export type UiPages = { pages: UiPage[]; samples: Sample[]; longSamples: Sample[] };
/** "default": realistic short values. "long": values that stress a layout (see longValue). */
export type SampleProfile = "default" | "long";

/** The pages a resource's operations allow, in the order a person meets them. */
export function resourcePages(r: ModelResource, model?: ApiModel): UiPage[] {
  const ops = new Set(r.operations);
  const at = (page: UiPage["page"], url: string): UiPage => ({ resource: r.path, page, url });
  const base = `/ui/${r.path}`;
  return [
    ...(ops.has("list") ? [at("list", base)] : []),
    at("new", `${base}/new`),
    at("new-invalid", `${base}/new`),
    ...(ops.has("get") ? [at("detail", `${base}/:id`)] : []),
    ...(ops.has("get") && editMethod(r) ? [at("edit", `${base}/:id/edit`)] : []),
    ...(ops.has("get") && ops.has("delete") ? [at("delete", `${base}/:id`)] : []),
    // The other layouts of the same resource, only where the spec asks for them (ui.view, ui.detail, ui.childTabs).
    ...(boardable(r) && r.ui?.view === "board" ? [at("board", `${base}?view=board`)] : []),
    ...(r.ui?.detail === "sheet" && ops.has("get") && ops.has("list") ? [at("sheet", `${base}?open=:id`)] : []),
    ...(model && tabsOf(r, model).length ? [at("tab", `${base}/:id?tab=${tabsOf(r, model)[0]}`)] : []),
  ];
}

/**
 * A value the field accepts, from its kind (src/model/kinds/): `<Label> <n>` for text (so unique fields differ by
 * `n`), `user<n>@example.com` for an email, `true` for a boolean, and for a number its min (1 when the min is 0 or
 * unset) kept within max, whole for an integer. As in the generated tests (src/backend/render-tests.ts), date field
 * `i` of row `n` is 2030-01-01 plus `n × K + i` days (`K` date fields on `r`, in UTC), so the row's dates are in
 * order, and a `values` field takes its default, else its first value. Any other text field that is not unique takes
 * its default when it has one.
 *
 * With `profile` "long" the text, email, number and `values` fields take longValue's stress values instead; dates,
 * booleans and a field's default stay as above (a date must stay a date, and a default is what the spec accepts).
 */
export function sampleValue(f: ModelField, n: number, r: ModelResource, profile: SampleProfile = "default"): SampleValue {
  if (profile === "long") {
    const v = longValue(f, n, r);
    if (v !== undefined) return v;
  }
  return kindOf(f).sampleValue(f, n, r);
}

/** What the long profile writes into a string field with no maxLength: long enough to wrap three times on a phone. */
export const LONG_TEXT_LENGTH = 160;
/** The longest run of characters with no space or hyphen to break at, as in a URL or a UUID run. */
export const LONG_TOKEN_LENGTH = 90;
/** The number the long profile writes into a number field with no max. */
export const LONG_NUMBER = 9_999_999.99;
export const UNICODE_SAMPLE = "Ünïcødé 東京 שלום 👩‍💻";
const PROSE = "Long sample text that keeps going well past one line so wrapping, clamping and tooltips all get exercised ";
const MAIL_DOMAIN = "long-subdomain-for-layout-testing.example.com";

/** A string cut to at most `max` UTF-16 units and `max` code points, ending on a letter or digit, never inside a pair. */
function fit(s: string, max: number): string {
  let out = "";
  for (const ch of s) {
    if (out.length + ch.length > max || [...out].length + 1 > max) break;
    out += ch;
  }
  return out.replace(/[\s.,/:_-]+$/u, "") || out;
}

/** The `i`th free-text stress value: prose at length `max`, an unbroken token, then mixed Unicode; round again after that. */
function longText(i: number, n: number, max: number, unique: boolean): string {
  switch (i % 3) {
    case 0: {
      let s = "";
      while (s.length < max + PROSE.length) s += PROSE;
      return fit(unique ? `${n} ${s}` : s, max);
    }
    case 1: {
      const token = `https://example.com/a/very/long/unbroken/path/segment/${"0123456789abcdef".repeat(8)}`;
      return fit(token, Math.min(LONG_TOKEN_LENGTH, max));
    }
    default: {
      let s = "";
      // Whole units only: cutting a ZWJ sequence in half would be a different bug than the one under test.
      while (s.length + UNICODE_SAMPLE.length + 1 <= Math.min(max, 90)) s += `${UNICODE_SAMPLE} `;
      return (s.trim() || fit(UNICODE_SAMPLE, max)) + (unique && n > 1 ? ` ${n}` : "");
    }
  }
}

/**
 * The long profile's value for a field, or undefined to keep the ordinary one. A text field takes prose, an
 * unbroken token or mixed Unicode in turn (each at `maxLength`, else LONG_TEXT_LENGTH, token 90), an email a
 * 64-character local part, a number its max or LONG_NUMBER, a `values` field its longest value.
 */
function longValue(f: ModelField, n: number, r: ModelResource): SampleValue | undefined {
  switch (f.type) {
    case "text": {
      // Two paragraphs: long enough to clamp in a list and to wrap in the detail, with the line break the detail keeps.
      const max = f.maxLength ?? 600;
      return fit(`${longText(0, n, Math.floor(max / 2), false)}\n\n${longText(2, n, Math.floor(max / 2) - 2, false)}`, max);
    }
    case "url":
      return fit(`https://example.com/a/very/long/unbroken/path/segment/${"0123456789abcdef".repeat(12)}`, f.maxLength ?? 190);
    case "phone":
      return "+44 (0) 20.7946-0001";
    case "percent":
      return f.exclusiveMax !== undefined ? undefined : (f.max ?? 100);
    case "money": {
      const s = scaleFor(f);
      const big = minorOf(`9999999.${"9".repeat(s)}`.replace(/\.$/, ""), s)!;
      const cap = f.max !== undefined ? (minorOf(f.max, s) ?? big) : big;
      return f.exclusiveMax !== undefined || f.exclusiveMin !== undefined ? undefined : decimalOf(Math.max(Math.min(big, cap), f.min !== undefined ? (minorOf(f.min, s) ?? 0) : 0), s);
    }
    case "tags": {
      const count = Math.min(f.maxItems ?? 6, f.values?.length ?? 6, 6);
      return f.values ? f.values.slice(0, count) : Array.from({ length: count }, (_, i) => `${i + 1}-${"long-tag-".repeat(5)}`.slice(0, 40).replace(/-$/, "x"));
    }
    case "datetime":
      return undefined;
  }
  if (f.type === "number" || f.type === "integer") {
    const whole = f.type === "integer";
    let v = whole ? Math.floor(LONG_NUMBER) : LONG_NUMBER;
    if (f.max !== undefined) v = whole ? Math.floor(f.max) : f.max;
    if (f.min !== undefined && v < f.min) v = f.min;
    // An exclusive bound is never itself a valid value: keep the ordinary one, which the kind keeps inside.
    if ((f.exclusiveMax !== undefined && v >= f.exclusiveMax) || (f.exclusiveMin !== undefined && v <= f.exclusiveMin)) return undefined;
    return v;
  }
  if (f.type !== "string" || f.format === "date") return undefined;
  if (f.format === "email") return `${"abcdefghij".repeat(7).slice(0, 63)}${n % 10}@${MAIL_DOMAIN}`;
  if (f.values) return [...f.values].sort((a, b) => b.length - a.length)[0];
  const max = f.maxLength ?? LONG_TEXT_LENGTH;
  const free = r.allFields.filter((x) => x.type === "string" && !x.format && !x.values && !x.isRef);
  return longText(Math.max(0, free.indexOf(f)), n, max, !!f.unique);
}

/** The `n`th sample body of a resource: every field but its refs, which `refs` names with the parent's path. */
export function sampleBody(r: ModelResource, model: ApiModel, n = 1, profile: SampleProfile = "default"): Sample {
  const body: Sample["body"] = {};
  const refs: Sample["refs"] = {};
  const files: NonNullable<Sample["files"]> = {};
  for (const f of r.allFields) {
    if (f.isRef) refs[f.name] = model.resources.find((p) => p.name === f.isRef!.resource)!.path;
    else if (isFileField(f)) {
      const type = sampleTypeOf(f);
      const sample = SAMPLE_FILES[type];
      // A type with no sample (a family like text/*, or an unusual one) takes a line of text sent as that type.
      files[f.name] = { name: `${f.name}-${n}.${sample?.ext ?? "txt"}`, type: sample ? type : "text/plain", base64: sample?.base64 ?? SAMPLE_FILES["text/plain"]!.base64 };
    } else body[f.name] = sampleValue(f, n, r, profile);
  }
  return { resource: r.path, body, refs, ...(Object.keys(files).length ? { files } : {}) };
}

/** The shortest list of transitions (any: the app runs their guards and effects) from `from` to one of `to`. */
function pathFrom(r: ModelResource, from: string, to: string[]): ModelTransition[] | null {
  const seen = new Map<string, ModelTransition[]>([[from, []]]);
  const queue = [from];
  while (queue.length) {
    const s = queue.shift()!;
    if (to.includes(s)) return seen.get(s)!;
    for (const t of r.sm!.transitions.filter((x) => x.from.includes(s) && !seen.has(x.to))) {
      seen.set(t.to, [...seen.get(s)!, t]);
      queue.push(t.to);
    }
  }
  return null;
}

/**
 * The sample bodies in `profile`: parents first. A child whose whileParent leaves out its parent's initial state gets
 * `moves`, the transitions that take the parent sample into an allowed state before the child is created; a child a
 * move's guard asks for (one with `min`) is created before that move. With no such child, the samples are in model
 * order and carry no moves.
 */
export function samplesFor(model: ApiModel, profile: SampleProfile): Sample[] {
  const byName = new Map(model.resources.map((r) => [r.name, r]));
  const state = new Map<string, string>();
  const done = new Set<string>();
  const samples: Sample[] = [];
  const emit = (r: ModelResource): void => {
    if (done.has(r.name)) return;
    done.add(r.name);
    for (const f of r.allFields) if (f.isRef && f.isRef.resource !== r.name) emit(byName.get(f.isRef.resource)!);
    const moves: Move[] = [];
    for (const f of r.allFields) {
      const wp = f.isRef?.whileParent;
      const p = f.isRef && byName.get(f.isRef.resource);
      if (!wp || !p?.sm) continue;
      const now = state.get(p.name) ?? p.sm.initial;
      if (wp.states.includes(now)) continue;
      const path = pathFrom(p, now, wp.states);
      if (!path) continue;
      for (const t of path) {
        for (const g of t.guards) if ((g.min ?? 0) > 0 && g.child !== r.name) emit(byName.get(g.child)!);
        moves.push({ resource: p.path, transition: t.name });
      }
      state.set(p.name, path.at(-1)!.to);
    }
    samples.push({ ...sampleBody(r, model, 1, profile), ...(moves.length ? { moves } : {}) });
  };
  for (const r of model.resources) emit(r);
  return samples;
}

/** The contents of ui-pages.json: every page, the ordinary samples and the long profile's samples. */
export function uiPages(model: ApiModel, home: HomeId = "list"): UiPages {
  const overview: UiPage[] = home === "dashboard" ? [{ resource: "home", page: "home", url: "/ui/" }] : [];
  // An app with real sign-in has its sign-in page too: shot signed out (screenshots.py), under the resource name "auth".
  const signIn: UiPage[] = model.auth?.providers !== undefined ? [{ resource: "auth", page: "sign-in", url: "/ui/sign-in" }] : [];
  return { pages: [...overview, ...model.resources.flatMap((r) => resourcePages(r, model)), ...signIn], samples: samplesFor(model, "default"), longSamples: samplesFor(model, "long") };
}
