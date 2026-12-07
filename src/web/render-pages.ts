// Renders the per-resource page files (src/web/<n>.tsx) and src/web/routes.tsx. A page file holds only what differs
// between resources: its fields, labels, operations, filters, pagination, counters and nested lists, and its typed
// API calls, and the resource's UI store (a small Zustand store, so the spec never names one). Everything the pages
// do with that lives in the hand-written runtime (web-runtime/web/).
import { filterName } from "../http/filters";
import { isAudited, type ApiModel, type ModelResource, type ModelField } from "../model/api-model";
import { uiControl } from "../model/field-kinds";
import { LONG_TEXT_NAMES } from "../model/kinds/string";
import { TS_WEB_HEADER as HEADER } from "../shared/headers";
import { kebab, label } from "../shared/naming";
import { fieldLabel as messageLabel, lower } from "../model/messages";
import { acceptOf, isFileField } from "../model/files";
import { scaleOf } from "../model/formats";
import { BOARD_MAX_STATES, BOARD_MIN_STATES } from "../http/ui-options";
import { iconOf } from "./icons";
import { tonesFor } from "./tones";

export { LONG_TEXT_NAMES };

const q = (s: string): string => JSON.stringify(s);

export { label };

/** The plural heading and navigation label: the path with dashes as spaces, capitalised (`blog-posts` -> `Blog posts`). */
export const titleOf = (r: ModelResource): string => label(r.path);

/** The const a resource's config is exported as: `BlogPost` -> `blogPostResource`. */
export const configName = (r: ModelResource): string => `${r.name[0]!.toLowerCase()}${r.name.slice(1)}Resource`;

/** The const a resource's UI store is exported as: `BlogPost` -> `blogPostStore`. */
export const storeName = (r: ModelResource): string => `${r.name[0]!.toLowerCase()}${r.name.slice(1)}Store`;

/** Whether the resource's list can be a status board: a state machine and a list, with 3 to 7 states unless the spec asks for a board. */
export function boardable(r: ModelResource): boolean {
  if (!r.sm || !r.operations.includes("list")) return false;
  return r.ui?.view === "board" || (r.sm.states.length >= BOARD_MIN_STATES && r.sm.states.length <= BOARD_MAX_STATES);
}

/** The paths of the nested lists a resource's detail page shows as tabs (none unless the spec's ui.childTabs asks for them). */
export const tabsOf = (r: ModelResource, model: ApiModel): string[] =>
  r.ui?.childTabs === true && r.operations.includes("get")
    ? r.children.filter(({ ref }) => ref.nestedList).map(({ child }) => model.resources.find((c) => c.name === child)!.path)
    : [];

/** The method of the edit page: PATCH when the spec has update, else PUT when it has replace, else none. */
export function editMethod(r: ModelResource): "PUT" | "PATCH" | null {
  if (r.operations.includes("update")) return "PATCH";
  if (r.operations.includes("replace")) return "PUT";
  return null;
}

/** How the UI edits a field: its kind's control (src/model/field-kinds.ts), `ref` for a ref field. */
export const kind = uiControl;

/** The label a field's control gets: the spec's `label`, else its name split and capitalised; a ref takes its parent's name. The words of every message say the same (src/model/messages.ts). */
export function fieldLabel(f: ModelField): string {
  return messageLabel(f);
}

/** The fields that name a record, as a list for the page config; empty when the resource has no text field (a record is then "<Resource> 3F2A1C"). */
export const displayFields = (r: ModelResource): string[] => r.titleFields;

/** The field a row is shown by when one field names it, else none. Kept for callers that pick a row by one value. */
export function displayField(r: ModelResource): string | null {
  return r.titleFields.length === 1 ? r.titleFields[0]! : null;
}

/** What deleting a record means for the rows that refer to it, one entry per child resource, for the delete dialog. */
function consequences(r: ModelResource, model: ApiModel): string[] {
  return r.children.map(({ child, ref }) => {
      const c = model.resources.find((x) => x.name === child)!;
      const agg = r.aggs.find((a) => a.op === "count" && a.child === child && a.where === undefined);
      const count = ref.nestedList ? `{ nested: true }` : agg ? `{ field: ${q(agg.name)} }` : "null";
      return `{ child: ${q(c.path)}, plural: ${q(lower(label(c.path)))}, singular: ${q(lower(label(c.name)))}, onDelete: ${q(ref.onDelete)}, count: ${count} }`;
    });
}

function fieldLiteral(f: ModelField, model: ApiModel, r?: ModelResource): string {
  const parts = [`name: ${q(f.name)}`, `label: ${q(fieldLabel(f))}`, `kind: ${q(kind(f))}`, `required: ${f.required}`];
  if (f.default !== undefined) parts.push(`default: ${JSON.stringify(f.default)}`);
  if (f.immutable) parts.push(`immutable: true`);
  if (f.type === "money") parts.push(`currency: ${q(f.currency ?? "EUR")}`, `scale: ${scaleOf(f.currency ?? "EUR")}`);
  if (f.type === "text") parts.push(`long: true`);
  if (f.isRef) parts.push(`ref: ${q(model.resources.find((p) => p.name === f.isRef!.resource)!.path)}`);
  if (f.values) parts.push(`options: [${f.values.map(q).join(", ")}]`);
  if (isFileField(f)) parts.push(`accept: [${acceptOf(f).map(q).join(", ")}]`);
  const tones = r ? tonesFor(r, f) : undefined;
  if (tones) parts.push(`tones: { ${Object.entries(tones).map(([v, t]) => `${q(v)}: ${q(t)}`).join(", ")} }`);
  if (f.server) parts.push(`server: ${q(f.server === "state" && r?.sm?.editable ? "editOnly" : "readOnly")}`);
  if (f.user) parts.push(`user: true`);
  return `{ ${parts.join(", ")} }`;
}

const list = (items: string[]): string => `[${items.join(", ")}]`;

/** src/web/<n>.tsx: the typed API calls and the page config of one resource. */
export function renderResourcePage(r: ModelResource, model: ApiModel): string {
  const n = kebab(r.name);
  const edit = editMethod(r);
  const editSchema = edit === "PATCH" ? `update${r.name}Schema` : edit === "PUT" ? `replace${r.name}Schema` : null;
  const editType = edit === "PATCH" ? `Update${r.name}` : edit === "PUT" ? `Replace${r.name}` : null;
  const paginate = r.paginate ? `{ defaultLimit: ${r.paginate.defaultLimit}, maxLimit: ${r.paginate.maxLimit} }` : "null";
  const shared = [`create${r.name}Schema as createSchema`, ...(editSchema ? [`${editSchema} as editSchema`] : []), `type Create${r.name} as Create`, ...(editType ? [`type ${editType} as Edit`] : [])];
  const counters = r.counters.map(
    (c) => `{ action: ${q(c.action)}, label: ${q(label(c.action))}, input: ${q(c.input)}, inputLabel: ${q(`${label(c.action)} ${label(c.input).toLowerCase()}`)} }`,
  );
  const nested = r.children
    .filter(({ ref }) => ref.nestedList)
    .map(({ child, ref }) => `{ child: ${q(model.resources.find((c) => c.name === child)!.path)}, field: ${q(ref.field)} }`);
  const actions = [
    ...(r.actions ?? []).map((a) => `{ name: ${q(a.name)}, label: ${q(a.label ?? label(a.name))}${a.icon ? `, icon: ${q(a.icon)}` : ""} }`),
    ...(r.sm?.transitions ?? []).map(
      (t) => `{ name: ${q(t.name)}, label: ${q(t.label ?? label(t.name))}, field: ${q(r.sm!.field)}, from: [${t.from.map(q).join(", ")}], to: ${q(t.to)}${t.icon ? `, icon: ${q(t.icon)}` : ""} }`,
    ),
  ];
  // The archive: Archive and Restore buttons (each enabled on the right rows), and the column that says when.
  if (r.archive) {
    actions.push(`{ name: "archive", label: "Archive", archived: false, icon: "archive" }`, `{ name: "restore", label: "Restore", archived: true, icon: "archive-restore" }`);
  }
  // Aggregates are read-only numbers the server adds to every row.
  const aggregates = r.aggs.map(
    (a) =>
      `{ name: ${q(a.name)}, label: ${q(label(a.name))}, kind: ${a.currency !== undefined ? '"money"' : '"number"'}, ${a.currency !== undefined ? `currency: ${q(a.currency)}, scale: ${scaleOf(a.currency)}, ` : ""}required: false, server: "readOnly" }`,
  );
  const display = displayFields(r);
  const impact = consequences(r, model);
  const links = r.joins.map((j) => {
    const target = model.resources.find((x) => x.name === j.target)!;
    return `{ name: ${q(j.field)}, label: ${q(`${j.label[0]!.toUpperCase()}${j.label.slice(1)}`)}, kind: "links", required: false, ref: ${q(target.path)} }`;
  });
  const modes = r.filterSpecs
    .filter((f) => f.match !== "exact")
    .map((f) => `${q(f.field)}: { match: ${q(f.match)}${f.range ? `, range: ${q(f.range)}` : ""} }`);
  return `${[
    HEADER,
    `import type { ${r.name} as Row } from "../db/${n}-schema.ts";`,
    `import { ${shared.join(", ")} } from "../shared/${n}.ts";`,
    `import { resourceApi } from "./runtime/api.ts";`,
    `import type { ResourceConfig } from "./runtime/config.ts";`,
    `import { createPageStore } from "./runtime/store.ts";`,
    ...(isAudited(model, r) ? [`import { historyPanel } from "./runtime/history.tsx";`] : []),
    ``,
    `/** The API calls the ${r.name} pages make, typed by the shared zod schemas and the table's row. */`,
    `export const api = resourceApi<Row, Create, ${editType ? "Edit" : "never"}>(${q(r.path)}, { edit: ${edit ? q(edit) : "null"}, paginate: ${paginate} });`,
    ``,
    `/** What the ${r.name} pages hold that the server never sees: filters, ticked rows, a half-done new ${label(r.name).toLowerCase()}. */`,
    `export const ${storeName(r)} = createPageStore();`,
    ``,
    `/** What the ${r.name} pages show; everything they do with it is in ./runtime/. */`,
    `export const ${configName(r)}: ResourceConfig = {`,
    `  path: ${q(r.path)},`,
    `  title: ${q(titleOf(r))},`,
    `  icon: ${q(iconOf(r))},`,
    `  singular: ${q(label(r.name))},`,
    `  display: ${list(display.map(q))},`,
    `  fields: [`,
    ...r.allFields.map((f) => `    ${fieldLiteral(f, model, r)},`),
    ...r.serverFields.map((f) => `    ${fieldLiteral(f, model, r)},`),
    ...links.map((l) => `    ${l},`),
    ...(r.archive ? [`    { name: "archivedAt", label: "Archived", kind: "text", required: false, server: "readOnly" },`] : []),
    ...aggregates.map((a) => `    ${a},`),
    `  ],`,
    `  list: ${r.operations.includes("list")},`,
    `  get: ${r.operations.includes("get")},`,
    `  edit: ${edit ? q(edit) : "null"},`,
    `  delete: ${r.operations.includes("delete")},`,
    ...(r.csv ? [`  csv: { export: ${r.csv.export === true}, import: ${r.csv.import === true} },`] : []),
    `  filters: ${list([...new Set(r.filters.map((e) => filterName(e)))].map(q))},`,
    ...(modes.length ? [`  filterModes: { ${modes.join(", ")} },`] : []),
    ...(r.searchFields.length ? [`  search: true,`] : []),
    ...(r.sortFields.length ? [`  sortable: ${list(r.sortFields.map(q))},`] : []),
    `  paginate: ${paginate},`,
    `  counters: ${list(counters)},`,
    ...(r.archive ? [`  archive: true,`] : []),
    ...(actions.length ? [`  actions: ${list(actions)},`] : []),
    `  nested: ${list(nested)},`,
    ...(impact.length ? [`  consequences: ${list(impact)},`] : []),
    ...(isAudited(model, r) ? [`  panel: historyPanel(${q(r.name)}),`] : []),
    `  view: ${q(r.ui?.view ?? "table")},`,
    `  detail: ${q(r.ui?.detail ?? "page")},`,
    `  childTabs: ${r.ui?.childTabs === true},`,
    ...(r.sm ? [`  stateField: ${q(r.sm.field)},`] : []),
    ...(r.aggs.length ? [`  aggregates: ${list(r.aggs.map((a) => `{ name: ${q(a.name)}, label: ${q(label(a.name))}, op: ${q(a.op)} }`))},`] : []),
    `  newestLast: ${r.sort === undefined},`,
    `  createSchema,`,
    `  editSchema: ${editSchema ? "editSchema" : "null"},`,
    `  api,`,
    `  store: ${storeName(r)},`,
    `};`,
  ].join("\n")}\n`;
}

/** src/web/routes.tsx: every resource's config, parents first, for the router, the navigation and ref lookups. */
export function renderRoutes(model: ApiModel): string {
  return `${[
    HEADER,
    ...model.resources.map((r) => `import { ${configName(r)} } from "./${kebab(r.name)}.tsx";`),
    `import type { ResourceConfig } from "./runtime/config.ts";`,
    ``,
    `/** Every resource, parents first: the router, the navigation and the ref columns and selects read this list. */`,
    `export const RESOURCES: ResourceConfig[] = [${model.resources.map(configName).join(", ")}];`,
  ].join("\n")}\n`;
}

/** The page file names the generator itself takes in src/web/: no resource's page file may be one of them. */
export const RESERVED_PAGE_FILES: readonly string[] = ["main", "routes"];
