// What a generated page file (src/web/<n>.tsx) tells the runtime about one resource. Everything the pages do is
// the same for every resource; only this differs. No DOM here, so node --test can run it.
// Copied as is into every --ui app (src/web/runtime/config.ts).
import type { ZodType } from "zod";
import type { ResourceApi } from "./api.ts";
import { routeUrl } from "./router.ts";
import type { PageStore } from "./store.ts";

/**
 * How a field is edited: text (email: an email input; date: a date input), a TextArea, a number, a Checkbox, a select
  * of parents (ref), a select of the field's own options (select), a file input that uploads at once (file, image), or a multiple select of another resource's rows (links).
  */
export type FieldKind = "text" | "email" | "date" | "textarea" | "number" | "integer" | "boolean" | "ref" | "select" | "datetime" | "money" | "url" | "tel" | "percent" | "tags" | "file" | "image" | "links";

/** How a status value is badged; the same five in every kit. */
export type Tone = "success" | "neutral" | "warning" | "danger" | "info";

export type FieldConfig = {
  name: string;
  label: string;
  kind: FieldKind;
  /** Must be given on create (no default, not optional). */
  required: boolean;
  default?: string | number | boolean | string[];
  /** Shown read-only on the edit page and never sent there. */
  immutable?: boolean;
  /** For money: the ISO 4217 code and the number of decimals it has (JPY 0, EUR 2, KWD 3). */
  currency?: string;
  scale?: number;
  /** A long text field (type `text`): unlike other textareas it is a column of the list, clamped to one line. */
  long?: boolean;
  /** For a ref: the parent resource's path; for links: the linked resource's path. */
  ref?: string;
  /** For a select: the values the field takes, each shown as itself. */
  options?: string[];
  /** For a file or image: the types its input offers (a type like `image/png` or a family like `image/*`). */
  accept?: string[];
  /** For a select: each value's badge tone in a table and on the detail page. */
  tones?: Record<string, Tone>;
  /**
   * Set by the server: "readOnly" is in no form (a state, a read-only, owner or computed field, an aggregate); "editOnly"
   * is not in the new form but may be changed on edit (an editable state, whose moves the server checks).
   */
  server?: "readOnly" | "editOnly";
  /** Holds a signed-in user's id: its filter also offers "Mine" (`?<field>=me`). */
  user?: true;
};

/**
 * What deleting a record means for the rows of a child resource that refer to it: a cascade deletes them with it, a
 * restrict refuses the delete while there are any. `count` says where the number comes from: the child's nested list
 * on the detail page, a count aggregate on the row, or nowhere (the dialog then names the children without a number).
 */
export type Consequence = {
  child: string;
  plural: string;
  singular: string;
  onDelete: "cascade" | "restrict";
  count: { nested: true } | { field: string } | null;
};

/** How one filter matches, and for a range what its ends are. */
export type FilterMode = { match: "exact" | "any" | "range" | "contains"; range?: "number" | "integer" | "date" | "datetime" | "instant" | "money" };

export type CounterConfig = { action: string; label: string; input: string; inputLabel: string };

/**
 * A custom action (src/server/<n>.custom.ts) or a state machine's transition: `POST /<path>/<id>/<name>`, a button on
 * the detail page. A transition names its state `field` and the states it moves `from`: its button is enabled only then.
 */
export type ActionConfig = {
  name: string;
  label: string;
  field?: string;
  from?: string[];
  to?: string;
  /** The archive's own buttons: `false` (Archive) is enabled on a live row, `true` (Restore) on an archived one. */
  archived?: boolean;
  /** A Lucide icon name for its button (the spec's `icon`). */
  icon?: string;
};

/** What a number aggregate of the row is, for the dashboard's totals. */
export type AggregateConfig = { name: string; label: string; op: "count" | "sum" | "min" | "max" | "avg" };

export type Row = { id: string } & Record<string, unknown>;
export type Body = Record<string, unknown>;

export type ResourceConfig = {
  path: string;
  /** The plural heading and navigation label, e.g. "Blog posts". */
  title: string;
  /** A Lucide icon name (the spec's `ui.icon`): beside its navigation link and above its empty list. */
  icon?: string;
  singular: string;
  /** The fields that name a record (at most 3, joined with " · "); empty for a resource with no text field. */
  display: string[];
  fields: FieldConfig[];
  list: boolean;
  get: boolean;
  /** The method of the edit page, or null when there is none. */
  edit: "PUT" | "PATCH" | null;
  delete: boolean;
  /** The CSV buttons of the list: export the rows shown, import a file; absent without `csv` in the spec. */
  csv?: { export: boolean; import: boolean };
  /** Field names usable as filters on the list; how each matches is in `filterModes` (exact when not there). */
  filters: string[];
  /** How a filter matches: exact (`?f=v`), any (`?f=a&f=b`), range (`?fMin`, `?fMax`) or contains (`?fContains`). */
  filterModes?: Record<string, FilterMode>;
  /** The list has a search box (`?q=`). */
  search?: boolean;
  /** The fields the list can be sorted by (`?sort=f`, `?sort=-f`), in the order the Sort by select offers them. */
  sortable?: string[];
  paginate: { defaultLimit: number; maxLimit: number } | null;
  counters: CounterConfig[];
  /** Archive and restore: archived rows are left out of the list unless the Archived filter asks for them. */
  archive?: true;
  /** The resource's custom actions; absent when it has none. */
  actions?: ActionConfig[];
  /** Child resources listed on this resource's detail page, and the child's field that refers here. */
  nested: { child: string; field: string }[];
  /** The child resources that refer to this one, for the delete dialog; absent when none does. */
  consequences?: Consequence[];
  /** A panel the detail page shows under the record (the History panel of an audited resource); absent when none. */
  panel?: (props: { id: string }) => unknown;
  /** How the list is shown by default: a table, or a board with a column per state (needs `stateField`). */
  view: "table" | "board";
  /** How a row opens from the list: its own page, or a side sheet over the list (`?open=<id>`). */
  detail: "page" | "sheet";
  /** Nested lists as tabs on the detail page, not one long page. */
  childTabs: boolean;
  /** The state machine's field (its `options` are the states, in order), when the resource has one. */
  stateField?: string;
  /** The number aggregates the rows carry, for the dashboard. */
  aggregates?: AggregateConfig[];
  /** Whether the list's own order is creation order (no spec `sort`): the dashboard's "Latest" then means the last rows. */
  newestLast: boolean;
  createSchema: ZodType;
  editSchema: ZodType | null;
  api: ResourceApi<Row, Body, Body>;
  /** The pages' UI state (filters, selection, the new-row draft): a store the page file makes, never sent anywhere. */
  store: PageStore;
};

/**
 * How a row is named wherever it is shown: its title fields' values (the non-blank ones, joined with " · "), else
 * the resource and the first six characters of its id, `Order 3F2A1C`. Never a whole id.
 */
export function displayOf(resource: ResourceConfig, row: Row): string {
  const parts = resource.display.map((name) => row[name]).filter((v): v is string => typeof v === "string" && v.trim() !== "");
  return parts.length ? parts.join(" · ") : `${resource.singular} ${row.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

/** How many states a board has columns for, at the fewest and the most that `auto` offers a board for. */
export const BOARD_STATES = { min: 3, max: 7 } as const;

/** Whether the list can be shown as a board: a state machine and a list; by default only for 3 to 7 states, always when the spec asks for a board. */
export function boardable(resource: ResourceConfig): boolean {
  if (!resource.list || resource.stateField === undefined) return false;
  if (resource.view === "board") return true;
  const n = resource.fields.find((f) => f.name === resource.stateField)?.options?.length ?? 0;
  return n >= BOARD_STATES.min && n <= BOARD_STATES.max;
}

/** The transitions of the state machine that leave `state` (each moves a row to another), for a card's move buttons. */
export function movesFrom(resource: ResourceConfig, state: string): ActionConfig[] {
  return (resource.actions ?? []).filter((a) => a.to !== undefined && a.field === resource.stateField && a.from?.includes(state) === true);
}

/** Where the navigation and "back to the list" go: the list page, or the new page for a resource without one. */
export function homeUrl(resource: ResourceConfig): string {
  return routeUrl(resource.list ? { page: "list", path: resource.path } : { page: "new", path: resource.path });
}

/** A count and its noun: `1 task`, `3 tasks`. */
const counted = (n: number, c: Consequence): string => `${n} ${n === 1 ? c.singular : c.plural}`;

/** A list in words: `a`, `a and b`, `a, b and c`. */
const inWords = (items: string[]): string => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/**
 * What the delete dialog of one record says, from what refers to it (`counts`: rows per child resource, where known).
 * A cascade child is deleted with the record: named with its count when the count is known. A restrict child that has
 * rows blocks the delete: the dialog says so (and `blocked` is set), and the server still has the last word if the
 * person confirms. A restrict child whose count is not known is named in the dialog, since the server will refuse if
 * it has any.
 */
export function deleteCopy(
  resource: ResourceConfig,
  row: Row,
  counts: Record<string, number>,
): { title: string; description: string; confirmLabel: string; blocked?: true } {
  const title = displayOf(resource, row);
  const kids = resource.consequences ?? [];
  const holding = kids.filter((c) => c.onDelete === "restrict" && (counts[c.child] ?? 0) > 0);
  const out = { title: `Delete “${title}”?`, confirmLabel: `Delete ${resource.singular.toLowerCase()}` };
  if (holding.length)
    return {
      ...out,
      description: `It still has ${inWords(holding.map((c) => counted(counts[c.child]!, c)))}, so it can't be deleted until they are deleted or moved.`,
      blocked: true,
    };
  const cascading = kids.filter((c) => c.onDelete === "cascade" && counts[c.child] !== 0);
  const known = cascading.filter((c) => counts[c.child] !== undefined).map((c) => counted(counts[c.child]!, c));
  const unknown = cascading.filter((c) => counts[c.child] === undefined).map((c) => c.plural);
  const guarded = kids.filter((c) => c.onDelete === "restrict" && counts[c.child] === undefined).map((c) => c.plural);
  const parts = [
    `This deletes the ${resource.singular.toLowerCase()}${known.length ? ` and its ${inWords(known)}` : ""}${unknown.length ? `${known.length ? ", and any" : " and any"} ${inWords(unknown)} it has` : ""}.`,
    ...(guarded.length ? [`It can't be deleted while it has ${inWords(guarded)}.`] : []),
    `You can't undo this.`,
  ];
  return { ...out, description: parts.join(" ") };
}

/** What the dialog for deleting several records says: their titles (three, then "and n more") and that it cannot be undone. */
export function deleteManyCopy(resource: ResourceConfig, rows: Row[]): { title: string; description: string; confirmLabel: string } {
  const n = rows.length;
  const noun = n === 1 ? resource.singular.toLowerCase() : resource.title.toLowerCase();
  const titles = rows.slice(0, 3).map((r) => `“${displayOf(resource, r)}”`);
  const shown = n > 3 ? `${titles.join(", ")} and ${n - 3} more` : inWords(titles);
  const cascades = (resource.consequences ?? []).filter((c) => c.onDelete === "cascade").map((c) => c.plural);
  return {
    title: `Delete ${n} ${noun}?`,
    description: `This deletes ${shown}${cascades.length ? `, and their ${inWords(cascades)}` : ""}. You can't undo this.`,
    confirmLabel: `Delete ${n} ${noun}`,
  };
}
