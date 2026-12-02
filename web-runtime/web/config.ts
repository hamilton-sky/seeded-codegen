// What a generated page file (src/web/<n>.tsx) tells the runtime about one resource. Everything the pages do is
// the same for every resource; only this differs. No DOM here, so node --test can run it.
// Copied as is into every --ui app (src/web/runtime/config.ts).
import type { ZodType } from "zod";
import type { ResourceApi } from "./api.ts";
import { routeUrl } from "./router.ts";
import type { PageStore } from "./store.ts";

/**
 * How a field is edited: text (email: an email input; date: a date input), a TextArea, a number, a Checkbox, a select
 * of parents (ref), or a select of the field's own options (select).
 */
export type FieldKind = "text" | "email" | "date" | "textarea" | "number" | "integer" | "boolean" | "ref" | "select";

export type FieldConfig = {
  name: string;
  label: string;
  kind: FieldKind;
  /** Must be given on create (no default, not optional). */
  required: boolean;
  default?: string | number | boolean;
  /** Shown read-only on the edit page and never sent there. */
  immutable?: boolean;
  /** For a ref: the parent resource's path. */
  ref?: string;
  /** For a select: the values the field takes, each shown as itself. */
  options?: string[];
  /**
   * Set by the server: "readOnly" is in no form (a state, a read-only, owner or computed field, an aggregate); "editOnly"
   * is not in the new form but may be changed on edit (an editable state, whose moves the server checks).
   */
  server?: "readOnly" | "editOnly";
};

export type CounterConfig = { action: string; label: string; input: string; inputLabel: string };

/**
 * A custom action (src/server/<n>.custom.ts) or a state machine's transition: `POST /<path>/<id>/<name>`, a button on
 * the detail page. A transition names its state `field` and the states it moves `from`: its button is enabled only then.
 */
export type ActionConfig = { name: string; label: string; field?: string; from?: string[] };

export type Row = { id: string } & Record<string, unknown>;
export type Body = Record<string, unknown>;

export type ResourceConfig = {
  path: string;
  /** The plural heading and navigation label, e.g. "Blog posts". */
  title: string;
  singular: string;
  /** The field a row is shown by elsewhere (its first required string field), or null for its id. */
  display: string | null;
  fields: FieldConfig[];
  list: boolean;
  get: boolean;
  /** The method of the edit page, or null when there is none. */
  edit: "PUT" | "PATCH" | null;
  delete: boolean;
  /** Field names usable as exact-match filters on the list. */
  filters: string[];
  paginate: { defaultLimit: number; maxLimit: number } | null;
  counters: CounterConfig[];
  /** The resource's custom actions; absent when it has none. */
  actions?: ActionConfig[];
  /** Child resources listed on this resource's detail page, and the child's field that refers here. */
  nested: { child: string; field: string }[];
  createSchema: ZodType;
  editSchema: ZodType | null;
  api: ResourceApi<Row, Body, Body>;
  /** The pages' UI state (filters, selection, the new-row draft): a store the page file makes, never sent anywhere. */
  store: PageStore;
};

/** How a row is named on other pages: its display field when set and not blank, else its id. */
export function displayOf(resource: ResourceConfig, row: Row): string {
  const value = resource.display === null ? undefined : row[resource.display];
  return typeof value === "string" && value.trim() !== "" ? value : row.id;
}

/** Where the navigation and "back to the list" go: the list page, or the new page for a resource without one. */
export function homeUrl(resource: ResourceConfig): string {
  return routeUrl(resource.list ? { page: "list", path: resource.path } : { page: "new", path: resource.path });
}
