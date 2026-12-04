// renderStepperSite(model, name, checks): the stepper site a `--ui <name>` app ships under stepper-site/, laid out as the
// stepper's docs/adding-your-app.md says: poms/<name>/ (config, base page, one POM module per resource) and
// stepper/sites/<name>/ (register.py, one PageModule of generic actions, a smoke workflow, and a workflow per spec
// check, <name>_check_<check name>.json, written as the spec gives it). The parts that are the
// same for every app are real Python files in src/web/stepper-site/, with the app's name filled in; the per-resource
// POM modules and the smoke workflow are generated here.
import { filterName } from "../http/filters";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasWorkspaces, type ApiModel, type ModelResource, type ModelField } from "../model/api-model";
import type { ListFilter } from "../model/lists";
import type { Check } from "../http/spec";
import { repoAsset } from "../shared/assets";
import { kebab } from "../shared/naming";
import { boardable, editMethod, fieldLabel, kind, label, tabsOf, titleOf } from "./render-pages";
import type { SampleValue } from "../model/field-kinds";
import { isFileField } from "../model/files";
import { scaleOf } from "../model/formats";
import type { ResolvedUi } from "../http/ui-options";
import { sampleBody, sampleValue, samplesFor } from "./samples";

type Value = SampleValue;
type Step = { action: string; description: string; extra: Record<string, unknown> };

const TEMPLATES = repoAsset("src", "web", "stepper-site");

/** A Python string literal (JSON's double-quoted strings are valid Python). */
const py = (s: string): string => JSON.stringify(s);
const upper = (s: string): string => s.replace(/-/g, "_").toUpperCase();
/** The resource's POM module: `BlogPost` -> `blog_post_page`. */
export const pomModule = (r: ModelResource): string => `${kebab(r.name).replace(/-/g, "_")}_page`;
const singular = (r: ModelResource): string => label(r.name).toLowerCase();
const has = (r: ModelResource, op: string): boolean => (r.operations as string[]).includes(op);
const hasEdit = (r: ModelResource): boolean => has(r, "get") && editMethod(r) !== null;
const hasDelete = (r: ModelResource): boolean => has(r, "get") && has(r, "delete");
const parentOf = (f: ModelField, model: ApiModel): ModelResource => model.resources.find((p) => p.name === f.isRef!.resource)!;
/** The custom actions and transitions shown on the detail page (none without one), each with its button label. */
/** The detail page's buttons: custom actions, then transitions (with the state field's label and their from-states). */
const actionsOf = (r: ModelResource): { name: string; label: string; state?: { label: string; from: string[]; to: string }; settledBy?: string }[] => {
  if (!has(r, "get")) return [];
  const sm = r.sm;
  const stateLabel = sm ? fieldLabel(r.serverFields.find((f) => f.name === sm.field)!) : "";
  return [
    ...(r.actions ?? []).map((a) => ({ name: a.name, label: a.label ?? label(a.name) })),
    ...(sm?.transitions ?? []).map((t) => ({ name: t.name, label: t.label ?? label(t.name), state: { label: stateLabel, from: t.from, to: t.to } })),
    // Archive and Restore are enabled in turn: each is done when the other one's button is.
    ...(r.archive ? [{ name: "archive", label: "Archive", settledBy: "restore" }, { name: "restore", label: "Restore", settledBy: "archive" }] : []),
  ];
};

function template(file: string, name: string): string {
  const cap = `${name[0]!.toUpperCase()}${name.slice(1)}`;
  return readFileSync(join(TEMPLATES, file), "utf8").replaceAll("__APP__", name.toUpperCase()).replaceAll("__App__", cap).replaceAll("__app__", name);
}

function locator(parts: { label?: string; role?: string; name?: string; css: string; description: string }): string {
  const args = [
    ...(parts.label !== undefined ? [`label=${py(parts.label)}`] : []),
    ...(parts.role !== undefined ? [`role=${py(parts.role)}`, `name=${py(parts.name ?? "")}`] : []),
    `css=${py(parts.css)}`,
    `description=${py(parts.description)}`,
  ];
  return `Locator(\n            ${args.join(",\n            ")},\n        )`;
}

const testid = (id: string): string => `[data-testid='${id}']`;

/** The Python `Field(...)` of one field, with the name of its Locator in the class's Locators. */
function fieldTuple(f: ModelField, model: ApiModel, locatorName: string, filter = false): string {
  const args = [py(f.name), py(fieldLabel(f)), py(kind(f)), `Locators.${locatorName}`];
  if (!filter && f.immutable) args.push("immutable=True");
  if (!filter && f.isRef) {
    const parent = parentOf(f, model);
    args.push(`ref=${py(parent.path)}`, `choose=${has(parent, "list") ? "True" : "False"}`);
    // A parent with no title is shown by a made-up label (runtime displayOf): the stepper works it out from the id.
    if (has(parent, "list") && parent.titleFields.length === 0) args.push(`untitled=${py(label(parent.name))}`);
  }
  return `Field(${args.join(", ")})`;
}

/** The many-to-many fields of a resource as form fields: name, label (the set in words, capitalised) and the linked resource's path. */
function linkFields(r: ModelResource, model: ApiModel): { name: string; label: string; ref: string }[] {
  return r.joins.map((j) => ({ name: j.field, label: `${j.label[0]!.toUpperCase()}${j.label.slice(1)}`, ref: model.resources.find((x) => x.name === j.target)!.path }));
}

/** One filter of a list as the POM needs it: its name and label, its kind, and how it matches. */
type FilterControl = { name: string; label: string; kind: string; spec: ListFilter; choose: boolean };

/** The list's filters, in the spec's order; a many-to-many field is a "links" control. */
function filterControls(r: ModelResource, model: ApiModel): FilterControl[] {
  return r.filterSpecs.map((spec) => {
    const f = [...r.allFields, ...r.serverFields].find((x) => x.name === spec.field);
    if (f) return { name: f.name, label: fieldLabel(f), kind: kind(f), spec, choose: f.isRef ? has(parentOf(f, model), "list") : true };
    const j = r.joins.find((x) => x.field === spec.field)!;
    return { name: j.field, label: `${j.label[0]!.toUpperCase()}${j.label.slice(1)}`, kind: "links", spec, choose: has(model.resources.find((x) => x.name === j.target)!, "list") };
  });
}

/** The Python `Field(...)` of a filter: its control, how it matches, and for a range its other end and the type of its ends. */
function filterTuple(c: FilterControl): string {
  const up = upper(c.name);
  const args = [py(c.name), py(c.label), py(c.kind), `Locators.FILTER_${up}${c.spec.match === "range" ? "_MIN" : ""}`];
  if (c.choose && (c.kind === "ref" || c.kind === "links")) args.push(`choose=True`);
  if (c.spec.match !== "exact") args.push(`match=${py(c.spec.match)}`);
  if (c.spec.match === "range") args.push(`upper=Locators.FILTER_${up}_MAX`, `range=${py(c.spec.range ?? "number")}`);
  return `Field(${args.join(", ")})`;
}

/** poms/<name>/pages/<resource>_page.py: the resource's list, form and detail pages, and its RESOURCE. */
export function renderResourcePom(r: ModelResource, model: ApiModel, name: string): string {
  const p = r.path;
  const one = singular(r);
  const actions = actionsOf(r);
  // Fields the server sets (state, readOnly, owner, computed) and aggregates: shown on the pages, never in the form.
  const shown = [
    ...r.serverFields.map((f) => ({ name: f.name, label: fieldLabel(f), kind: kind(f) })),
    ...r.aggs.map((a) => ({ name: a.name, label: label(a.name), kind: a.currency !== undefined ? "money" : "number" })),
  ];
  const out: string[] = [
    `"""`,
    `${name}/pages/${pomModule(r)}.py — the ${r.path} pages of ${name}.`,
    ``,
    `Generated by seeded-codegen (--ui ${name}). Do not edit by hand: change the spec`,
    `and regenerate. What these pages do is in base_page.py; this file says only`,
    `which elements they have.`,
    `"""`,
    `from __future__ import annotations`,
    ``,
    `from poms.${name}.pages.base_page import ${[
      ...(actions.length ? ["Action"] : []),
      ...(has(r, "get") && r.counters.length ? ["Counter"] : []),
      ...(has(r, "get") ? ["DetailPage"] : []),
      "Field",
      "FormPage",
      ...(boardable(r) ? ["BoardPage"] : []),
      ...(has(r, "list") ? ["ListPage"] : []),
      "Resource",
    ].join(", ")}`,
    `from poms.shared.locator import Locator`,
    ``,
  ];
  if (has(r, "list")) {
    const controls = filterControls(r, model);
    const search = r.searchFields.length > 0;
    const sorts = r.sortFields.length > 0;
    const anchor = search ? `${p}-search` : controls[0] ? `${p}-filter-${controls[0].name}${controls[0].spec.match === "range" ? "-min" : ""}` : `${p}-sort`;
    out.push(
      ``,
      `class ${r.name}ListPage(ListPage):`,
      `    """The ${p} list: ${controls.length || search || sorts ? "filters, " : ""}a table or its empty state${r.paginate ? ", pagination" : ""}."""`,
      ``,
      `    PATH = ${py(p)}`,
      ``,
      `    class Locators:`,
      `        NAV_LINK = ${locator({ role: "link", name: titleOf(r), css: testid(`nav-${p}`), description: `the ${p} link in the main navigation` })}`,
      `        NEW = ${locator({ role: "button", name: "New", css: testid(`${p}-new`), description: `the New button of the ${p} list` })}`,
    );
    if (controls.length || search || sorts) {
      out.push(`        APPLY = ${locator({ role: "button", name: "Apply", css: `form:has(${testid(anchor)}) button[type='submit']`, description: `the Apply button of the ${p} filters` })}`);
      out.push(`        CLEAR = ${locator({ role: "button", name: "Clear", css: testid(`${p}-clear-filters`), description: `the Clear button of the ${p} filters` })}`);
      if (search) out.push(`        SEARCH = ${locator({ label: "Search", css: testid(`${p}-search`), description: `the search box above the ${p} table` })}`);
      if (sorts) out.push(`        SORT = ${locator({ label: "Sort by", css: testid(`${p}-sort`), description: `the Sort by select above the ${p} table` })}`);
      for (const c of controls) {
        const id = `${p}-filter-${c.name}`;
        if (c.spec.match === "range") {
          out.push(
            `        FILTER_${upper(c.name)}_MIN = ${locator({ label: `${c.label} from`, css: testid(`${p}-filter-${c.name}-min`), description: `the lower end of the ${c.label} filter above the ${p} table` })}`,
            `        FILTER_${upper(c.name)}_MAX = ${locator({ label: `${c.label} to`, css: testid(`${p}-filter-${c.name}-max`), description: `the upper end of the ${c.label} filter above the ${p} table` })}`,
          );
        } else {
          const shown = c.spec.match === "contains" ? `${c.label} contains` : c.label;
          out.push(`        FILTER_${upper(c.name)} = ${locator({ label: shown, css: testid(id), description: `the ${shown} filter above the ${p} table` })}`);
        }
      }
    }
    if (r.paginate) out.push(`        NEXT = ${locator({ role: "button", name: "Next", css: `${testid(`${p}-pagination`)} button:last-of-type`, description: `the Next button under the ${p} table` })}`);
    out.push(
      ``,
      `    FILTERS = (`,
      ...controls.map((c) => `        ${filterTuple(c)},`),
      `    )`,
      ...(search ? [`    SEARCHABLE = True`] : []),
      ...(sorts ? [`    SORTABLE = True`] : []),
      ``,
    );
  }
  out.push(
    ``,
    `class ${r.name}FormPage(FormPage):`,
    `    """The ${one} form: ${hasEdit(r) ? "new (Create) and edit (Save)" : "new (Create)"}."""`,
    ``,
    `    PATH = ${py(p)}`,
    ``,
    `    class Locators:`,
    `        CREATE = ${locator({ role: "button", name: "Create", css: testid(`${p}-submit`), description: `the Create button of the new ${one} form` })}`,
    ...(hasEdit(r) ? [`        SAVE = ${locator({ role: "button", name: "Save", css: testid(`${p}-submit`), description: `the Save button of the ${one} edit form` })}`] : []),
    ...[...r.allFields.map((f) => ({ name: f.name, label: fieldLabel(f) })), ...linkFields(r, model).map((l) => ({ name: l.name, label: l.label }))].map(
      (f) => `        FIELD_${upper(f.name)} = ${locator({ label: f.label, css: testid(`${p}-field-${f.name}`), description: `the ${f.label} field of the ${one} form` })}`,
    ),
    ``,
    `    FIELDS = (`,
    ...r.allFields.map((f) => `        ${fieldTuple(f, model, `FIELD_${upper(f.name)}`)},`),
    ...linkFields(r, model).map((l) => `        Field(${py(l.name)}, ${py(l.label)}, "links", Locators.FIELD_${upper(l.name)}, ref=${py(l.ref)}, choose=True),`),
    `    )`,
    ``,
  );
  if (has(r, "get")) {
    out.push(
      ``,
      `class ${r.name}DetailPage(DetailPage):`,
      `    """A ${one}'s page: its values${r.counters.length ? ", counters" : ""}${actions.length ? ", custom actions" : ""}${hasEdit(r) ? ", Edit" : ""}${hasDelete(r) ? ", Delete" : ""}."""`,
      ``,
      `    PATH = ${py(p)}`,
      ``,
      `    class Locators:`,
    );
    const lines: string[] = [];
    if (hasEdit(r)) lines.push(`        EDIT = ${locator({ role: "button", name: "Edit", css: testid(`${p}-edit`), description: `the Edit button on a ${one}'s page` })}`);
    if (hasDelete(r)) {
      lines.push(
        `        DELETE = ${locator({ role: "button", name: "Delete", css: testid(`${p}-delete`), description: `the Delete button on a ${one}'s page` })}`,
        `        CONFIRM_DELETE = ${locator({ role: "button", name: `Delete ${one.toLowerCase()}`, css: testid(`${p}-confirm-delete`), description: `the Delete button in the delete ${one} dialog` })}`,
      );
    }
    for (const c of r.counters) {
      const input = `${label(c.action)} ${label(c.input).toLowerCase()}`;
      lines.push(
        `        COUNTER_${upper(c.action)}_INPUT = ${locator({ label: input, css: testid(`${p}-counter-${c.action}-input`), description: `the ${input} input on a ${one}'s page` })}`,
        `        COUNTER_${upper(c.action)}_BUTTON = ${locator({ role: "button", name: label(c.action), css: testid(`${p}-counter-${c.action}-button`), description: `the ${label(c.action)} button on a ${one}'s page` })}`,
      );
    }
    for (const a of actions) {
      lines.push(
        `        ACTION_${upper(a.name)} = ${locator({ role: "button", name: a.label, css: testid(`${p}-action-${a.name}`), description: `the ${a.label} button on a ${one}'s page` })}`,
      );
    }
    out.push(...(lines.length ? lines : [`        pass`]), ``);
    out.push(
      `    COUNTERS = (`,
      ...r.counters.map(
        (c) => `        Counter(${py(c.action)}, ${py(label(c.field))}, Locators.COUNTER_${upper(c.action)}_INPUT, Locators.COUNTER_${upper(c.action)}_BUTTON),`,
      ),
      `    )`,
      ``,
    );
    if (actions.length) {
      out.push(`    ACTIONS = (`, ...actions.map(
        (a) =>
          `        Action(${py(a.name)}, ${py(a.label)}, Locators.ACTION_${upper(a.name)}${a.state ? `, state_label=${py(a.state.label)}, from_states=(${a.state.from.map((f) => `${py(f)}, `).join("")}), to_state=${py(a.state.to)}` : ""}${a.settledBy ? `, settled_by=Locators.ACTION_${upper(a.settledBy)}` : ""}),`,
      ), `    )`, ``);
    }
  }
  if (boardable(r)) {
    out.push(
      ``,
      `class ${r.name}BoardPage(BoardPage):`,
      `    """The ${p} list as a status board: a column per state of ${r.sm!.field}."""`,
      ``,
      `    PATH = ${py(p)}`,
      `    STATES = (${r.sm!.states.map((v) => `${py(v)}, `).join("")})`,
      ``,
    );
  }
  out.push(
    ``,
    `RESOURCE = Resource(`,
    `    path=${py(p)},`,
    `    singular=${py(label(r.name))},`,
    `    fields=${r.name}FormPage.FIELDS,`,
    ...(shown.length ? [`    shown=(`, ...shown.map((f) => `        Field(${py(f.name)}, ${py(f.label)}, ${py(f.kind)}, None),`), `    ),`] : []),
    `    form_page=${r.name}FormPage,`,
    `    list_page=${has(r, "list") ? `${r.name}ListPage` : "None"},`,
    `    detail_page=${has(r, "get") ? `${r.name}DetailPage` : "None"},`,
    `    edit=${hasEdit(r) ? "True" : "False"},`,
    `    delete=${hasDelete(r) ? "True" : "False"},`,
    `    filters=(${[...new Set(r.filters.map((f) => filterName(f)))].map((f) => `${py(f)}, `).join("")}),`,
    `    paginated=${r.paginate ? "True" : "False"},`,
    `    counters=${has(r, "get") ? `${r.name}DetailPage.COUNTERS` : "()"},`,
    ...(actions.length ? [`    actions=${r.name}DetailPage.ACTIONS,`] : []),
    ...(boardable(r) ? [`    board_page=${r.name}BoardPage,`, `    states=(${r.sm!.states.map((v) => `${py(v)}, `).join("")}),`] : []),
    ...(tabsOf(r, model).length ? [`    tabs=(${tabsOf(r, model).map((t) => `${py(t)}, `).join("")}),`] : []),
    ...(r.ui?.detail === "sheet" && has(r, "get") && has(r, "list") ? [`    sheet=True,`] : []),
    `)`,
  );
  return `${out.join("\n")}\n`;
}

// ---------- The smoke workflow ----------

const idKey = (r: ModelResource): string => `${r.path.replace(/-/g, "_")}_id`;
const idRef = (r: ModelResource): string => `{{${idKey(r)}}}`;

/** The fields a resource's table shows: all but long text, unless that is all it has. */
function columns(r: ModelResource, omit?: string): ModelField[] {
  const shown = r.allFields.filter((f) => f.name !== omit);
  const short = shown.filter((f) => kind(f) !== "textarea" || f.type === "text");
  return short.length ? short : shown;
}

/**
 * A value for an edit that differs from `current`: a string's next sample, a number one up, a boolean flipped. Never
 * a date or a `values` field: their next sample would not be a valid change (another row's dates, the same value).
 */
function editValue(r: ModelResource, current: Record<string, Value>): [ModelField, Value] | null {
  const editable = r.allFields.filter((f) => !f.immutable && !f.isRef);
  const strings = editable.filter((f) => f.type === "string" && f.format !== "date" && !f.values);
  const text = strings.find((f) => f.format !== "email") ?? strings[0];
  if (text) {
    // The second sample is the field's default when it has one, which the row was created with: append to it then.
    const v = sampleValue(text, 2, r);
    return [text, v === current[text.name] ? `${String(v)} 2` : v];
  }
  const num = editable.find((f) => (f.type === "integer" || f.type === "number") && (f.max === undefined || Number(current[f.name]) + 1 <= f.max));
  if (num) return [num, Number(current[num.name]) + 1];
  const bool = editable.find((f) => f.type === "boolean");
  if (bool) return [bool, !current[bool.name]];
  return null;
}

/** The role of `auth.roles` that the permission rules name most often (the first on a tie); "" when no rule names one. */
function broadestRole(model: ApiModel): string {
  const named = new Map<string, number>();
  for (const r of model.resources) {
    const p = r.permissions;
    if (p === undefined) continue;
    for (const rule of [p.create, p.read, p.update, p.delete, ...Object.values(p.actions ?? {})]) for (const w of rule ?? []) named.set(w, (named.get(w) ?? 0) + 1);
  }
  let best = "";
  for (const role of model.auth?.roles ?? []) if ((named.get(role) ?? 0) > (named.get(best) ?? 0)) best = role;
  return best;
}

/**
 * What a flow step says for one field: the value as the API stores it, or, for a field typed one way and shown another,
 * `{ input, shown }`. Assumes the browser's zone is UTC and its locale en-US, which is how the accept harness starts it.
 */
export function uiValue(f: ModelField, v: Value): Value | { input: string; shown: string } {
  if (f.type === "datetime" && typeof v === "string") {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?(?:\.\d+)?Z$/.exec(v);
    if (!m) return v;
    const sec = m[3] && m[3] !== "00" ? `:${m[3]}` : "";
    return { input: `${m[1]}T${m[2]}${sec}`, shown: `${m[1]} ${m[2]}${sec} UTC` };
  }
  if (f.type === "money" && typeof v === "string") {
    const scale = scaleOf(f.currency ?? "EUR");
    return { input: v, shown: new Intl.NumberFormat("en-US", { style: "currency", currency: f.currency ?? "EUR", minimumFractionDigits: scale, maximumFractionDigits: scale }).format(v as unknown as number) };
  }
  if (f.type === "percent") return { input: String(v), shown: `${String(v)}%` };
  if (f.type === "tags" && Array.isArray(v)) return { input: v.join(", "), shown: v.join(" ") };
  return v;
}
const uiValues = (r: ModelResource, values: Record<string, Value>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => {
    const f = r.allFields.find((x) => x.name === k);
    return [k, f && !f.isRef ? uiValue(f, v) : v];
  }));

/**
 * stepper/sites/<name>/workflows/<name>_smoke.json: for every resource, parents first, create a row with the
 * sample values, open the list and find the row, open its page and check it, edit it when it has an edit page, use
 * each counter once, and check a parent's nested list shows the child; then delete children before parents.
 */
export function renderSmokeWorkflow(model: ApiModel, name: string, resolved: ResolvedUi): string {
  const steps: Step[] = [];
  const act = (a: string, description: string, extra: Record<string, unknown>) => steps.push({ action: `${name}_${a}`, description, extra });
  // An app with real sign-in: the smoke test signs in first, through test sign-in, as the role the rules name most.
  if (model.auth?.providers !== undefined) {
    const role = broadestRole(model);
    act("sign_in_as", role ? `Sign in as a ${role} (test sign-in)` : "Sign in (test sign-in)", { user: "smoke", ...(role ? { role } : {}) });
  }
  /** The values each created row has now, by resource path. */
  const rows = new Map<string, Record<string, Value>>();
  /** What a ref to the resource takes: its shown value, or its stored id. */
  const refValue = (parent: ModelResource): Value => {
    const row = rows.get(parent.path)!;
    // The select's option is the parent's title: its title fields' values joined as the UI joins them.
    const title = parent.titleFields.map((f) => row[f]).filter((v) => typeof v === "string" && v.trim() !== "");
    return has(parent, "list") && title.length ? title.join(" \u00b7 ") : idRef(parent);
  };
  const pick = (values: Record<string, Value>, fields: ModelField[]): Record<string, Value> =>
    Object.fromEntries(fields.filter((f) => f.name in values && !isFileField(f)).map((f) => [f.name, values[f.name]!]));
  /** What a page shows of a row's values: a file or image is a thumbnail or a link, not text a step can compare. */
  const shown = (r: ModelResource, values: Record<string, Value>): Record<string, Value> => pick(values, r.allFields);

  // Creation order and moves come from samplesFor: parents first, and a child whose `whileParent` leaves out its parent's
  // initial state is created only after the parent's page has taken the transitions into an allowed state.
  const byPath = new Map(model.resources.map((x) => [x.path, x]));
  for (const planned of samplesFor(model, "default")) {
    const r = byPath.get(planned.resource)!;
    const one = singular(r);
    const sample = sampleBody(r, model, 1);
    for (const move of planned.moves ?? []) {
      const parent = byPath.get(move.resource)!;
      const t = parent.sm!.transitions.find((x) => x.name === move.transition)!;
      const stateField = parent.serverFields.find((f) => f.name === parent.sm!.field)!;
      act("action", `Move the ${singular(parent)} to ${t.to} so a ${one} can be added`, { resource: parent.path, id: idRef(parent), action: t.name, values: { [fieldLabel(stateField)]: t.to } });
      rows.get(parent.path)![stateField.name] = t.to;
    }
    const values: Record<string, Value> = {};
    // A file field is given the name of the file the UI attaches (the stepper site picks real bytes by its extension).
    for (const f of r.allFields) values[f.name] = f.isRef ? refValue(parentOf(f, model)) : isFileField(f) ? sample.files![f.name]!.name : sample.body[f.name]!;
    rows.set(r.path, values);
    act("create", `Create a ${one}`, { resource: r.path, values: uiValues(r, values), store_id_as: idKey(r) });
    if (has(r, "list")) {
      act("open_list", `Open the ${r.path} list`, { resource: r.path });
      act("assert_row", `The ${r.path} list shows the new ${one}`, { resource: r.path, values: uiValues(r, pick(values, columns(r))) });
    }
    if (has(r, "get")) {
      act("open_detail", `Open the new ${one}'s page`, { resource: r.path, id: idRef(r) });
      act("assert_detail", `The ${one}'s page shows its values`, { resource: r.path, values: uiValues(r, shown(r, values)) });
      if (r.ui?.detail === "sheet" && has(r, "list")) {
        act("open_detail", `Open the new ${one} in the side sheet`, { resource: r.path, id: idRef(r), sheet: true });
        act("assert_detail", `The sheet shows the ${one}'s values`, { resource: r.path, values: uiValues(r, shown(r, values)) });
      }
      const change = hasEdit(r) ? editValue(r, values) : null;
      if (change) {
        const [f, v] = change;
        act("edit", `Change the ${one}'s ${fieldLabel(f).toLowerCase()}`, { resource: r.path, id: idRef(r), values: { [f.name]: v } });
        values[f.name] = v;
        act("assert_detail", `The ${one}'s page shows the new ${fieldLabel(f).toLowerCase()}`, { resource: r.path, values: { [f.name]: v } });
      }
      for (const c of r.counters) {
        const f = r.allFields.find((x) => x.name === c.field)!;
        const now = Number(values[c.field]);
        const top = c.ceiling ?? f.max;
        const amount = top !== undefined && now + 1 > top ? -1 : 1;
        act("counter", `Apply ${c.action} to the ${one}`, { resource: r.path, id: idRef(r), action: c.action, amount });
        values[c.field] = now + amount;
      }
    }
    if (boardable(r)) {
      // The new row starts in the state machine's first state; a board card is named as the UI names the row.
      const title = r.titleFields.map((f) => values[f]).filter((v) => typeof v === "string" && v.trim() !== "").join(" \u00b7 ");
      act("open_board", `Open the ${r.path} board`, { resource: r.path, ...(title ? { columns: { [r.sm!.initial]: [title] } } : {}) });
    }
    for (const f of r.allFields.filter((x) => x.isRef?.nestedList)) {
      const parent = parentOf(f, model);
      if (!has(parent, "get")) continue;
      act("open_detail", `Open the ${singular(parent)}'s page`, { resource: parent.path, id: idRef(parent) });
      if (tabsOf(parent, model).includes(r.path)) act("open_tab", `Open the ${singular(parent)}'s ${r.path} tab`, { resource: parent.path, tab: r.path });
      act("assert_row", `The ${singular(parent)}'s page lists the ${one}`, { resource: r.path, values: uiValues(r, pick(values, columns(r, f.name))) });
    }
  }

  if (resolved.home === "dashboard") act("open_home", "Open the dashboard", {});

  // Children before parents. A parent whose restricting child cannot be deleted keeps its row.
  const deleted = new Set<string>();
  for (const r of [...model.resources].reverse()) {
    if (!hasDelete(r)) continue;
    const blocked = r.children.some(({ child, ref }) => ref.onDelete === "restrict" && !deleted.has(child));
    if (blocked) continue;
    act("delete", `Delete the ${singular(r)}`, { resource: r.path, id: idRef(r) });
    deleted.add(r.name);
  }
  return `${JSON.stringify({ name: `${name} — smoke test`, description: `Create, list, open, edit and delete a row of every ${name} resource in the UI.`, steps }, null, 2)}\n`;
}

// ---------- The site ----------

function registerPy(name: string, login: boolean, workspaces = false): string {
  const cap = `${name[0]!.toUpperCase()}${name.slice(1)}`;
  return `"""
sites/${name}/register.py — Registers ${name}'s actions.

Generated by seeded-codegen (--ui ${name}). Imports are inside the function, so
importing this file costs no POM and no browser.
"""
from __future__ import annotations


def register(registry, screenshots_dir=None) -> None:
    from stepper.sites.${name}.pages.resource_actions import ${cap}ResourcePages
${login ? `    from stepper.sites.${name}.pages.session_actions import ${cap}SessionPages\n` : ""}${workspaces ? `    from stepper.sites.${name}.pages.workspace_actions import ${cap}WorkspacePages\n` : ""}
    ${cap}ResourcePages.register(registry)${login ? `\n    ${cap}SessionPages.register(registry)` : ""}${workspaces ? `\n    ${cap}WorkspacePages.register(registry)` : ""}
`;
}

/** Every file of the stepper site, keyed by its path in the app (under stepper-site/). */
export function renderStepperSite(model: ApiModel, name: string, checks: Check[] = [], resolved: ResolvedUi = { layout: "sidebar", home: "list" }): Map<string, string> {
  const poms = `stepper-site/poms/${name}`;
  const site = `stepper-site/stepper/sites/${name}`;
  const files = new Map<string, string>();
  const doc = (text: string): string => `"""${text}"""\n`;
  files.set(`${poms}/__init__.py`, doc(`${name} page objects, generated by seeded-codegen (--ui ${name}).`));
  files.set(`${poms}/config.py`, template("config.py", name));
  files.set(`${poms}/pages/__init__.py`, doc(`${name} pages: base_page.py and one module per resource.`));
  files.set(`${poms}/pages/base_page.py`, template("base_page.py", name));
  for (const r of model.resources) files.set(`${poms}/pages/${pomModule(r)}.py`, renderResourcePom(r, model, name));
  files.set(`${site}/__init__.py`, doc(`The ${name} stepper site, generated by seeded-codegen (--ui ${name}).`));
  const login = model.auth?.providers !== undefined;
  const workspaces = hasWorkspaces(model) || model.audit !== undefined;
  files.set(`${site}/register.py`, registerPy(name, login, workspaces));
  if (workspaces) {
    files.set(`${poms}/pages/workspaces_page.py`, template("workspaces_page.py", name));
    files.set(`${site}/pages/workspace_actions.py`, template("workspace_actions.py", name));
  }
  if (login) {
    files.set(`${poms}/pages/sign_in_page.py`, template("sign_in_page.py", name));
    files.set(`${site}/pages/session_actions.py`, template("session_actions.py", name));
  }
  files.set(`${site}/pages/__init__.py`, doc(`${name} glue actions.`));
  const modules = `{\n${model.resources.map((r) => `    ${py(r.path)}: ${py(pomModule(r))},`).join("\n")}\n}`;
  files.set(`${site}/pages/resource_actions.py`, template("resource_actions.py", name).replace("__RESOURCE_MODULES__", modules).replace("__HOME__", py(resolved.home)));
  files.set(`${site}/workflows/${name}_smoke.json`, renderSmokeWorkflow(model, name, resolved));
  for (const c of checks) {
    const path = `${site}/workflows/${name}_check_${c.name}.json`;
    if (files.has(path)) throw new Error(`check "${c.name}" would overwrite ${path}`);
    files.set(path, `${JSON.stringify({ name: `${name} — check: ${c.name}`, description: c.description, steps: c.steps }, null, 2)}\n`);
  }
  return files;
}
