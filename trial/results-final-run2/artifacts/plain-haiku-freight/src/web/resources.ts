/** The three resources of the desk, described once; the generic pages render them. */

import type { Row } from "./lib/api";

export type FieldKind = "text" | "number" | "boolean" | "choice" | "reference";

export interface FieldDef {
  name: string;
  kind: FieldKind;
  required?: boolean;
  positive?: boolean;
  choices?: readonly string[];
  refTo?: string;
  /** Set by the server; shown in lists and on the detail page, never in a form. */
  readonly?: boolean;
  /** Fixed once created: the edit form shows it as plain text. */
  immutable?: boolean;
  /** The list has a filter for it: a text box, or a Yes/No/Any select for booleans. */
  filter?: "text" | "boolean";
}

export interface ActionDef {
  name: string;
  label: string;
}

export interface ChildDef {
  path: string;
  refField: string;
}

export interface Resource {
  path: string;
  singular: string;
  plural: string;
  paged: boolean;
  displayField: string;
  fields: FieldDef[];
  actions: ActionDef[];
  children: ChildDef[];
}

export const PAGE_SIZE = 15;
export type Lookups = Record<string, Map<string, string>>;

const ID_FIELD: FieldDef = { name: "id", kind: "text", readonly: true };

const SHIPMENT_STATUSES = ["planned", "loading", "in-transit", "delivered", "refused", "cancelled"];

export const resources: Resource[] = [
  {
    path: "trucks",
    singular: "truck",
    plural: "Trucks",
    paged: false,
    displayField: "plate",
    fields: [
      { name: "plate", kind: "text", required: true },
      { name: "capacityKg", kind: "number", required: true, positive: true },
      {
        name: "status",
        kind: "choice",
        choices: ["available", "on-route", "maintenance"],
        readonly: true,
        filter: "text",
      },
      { name: "shipmentCount", kind: "number", readonly: true },
    ],
    actions: [
      { name: "service", label: "Service" },
      { name: "release", label: "Release" },
    ],
    children: [{ path: "shipments", refField: "truckId" }],
  },
  {
    path: "shipments",
    singular: "shipment",
    plural: "Shipments",
    paged: true,
    displayField: "reference",
    fields: [
      { name: "reference", kind: "text", required: true },
      { name: "origin", kind: "text", required: true },
      { name: "destination", kind: "text", required: true, filter: "text" },
      { name: "priority", kind: "choice", choices: ["standard", "express"], filter: "text" },
      { name: "truckId", kind: "reference", refTo: "trucks", required: true, filter: "text" },
      { name: "status", kind: "choice", choices: SHIPMENT_STATUSES, readonly: true, filter: "text" },
      { name: "packageCount", kind: "number", readonly: true },
      { name: "fragileCount", kind: "number", readonly: true },
      { name: "totalWeightKg", kind: "number", readonly: true },
      { name: "totalVolumeM3", kind: "number", readonly: true },
    ],
    actions: [
      { name: "load", label: "Load" },
      { name: "depart", label: "Depart" },
      { name: "deliver", label: "Deliver" },
      { name: "refuse", label: "Refuse" },
      { name: "cancel", label: "Cancel" },
    ],
    children: [{ path: "packages", refField: "shipmentId" }],
  },
  {
    path: "packages",
    singular: "package",
    plural: "Packages",
    paged: false,
    displayField: "label",
    fields: [
      { name: "shipmentId", kind: "reference", refTo: "shipments", required: true, immutable: true, filter: "text" },
      { name: "label", kind: "text", required: true },
      { name: "weightKg", kind: "number", required: true, positive: true },
      { name: "lengthCm", kind: "number", required: true, positive: true },
      { name: "widthCm", kind: "number", required: true, positive: true },
      { name: "heightCm", kind: "number", required: true, positive: true },
      { name: "fragile", kind: "boolean", filter: "boolean" },
      { name: "volumeM3", kind: "number", readonly: true },
    ],
    actions: [],
    children: [],
  },
];

export function findResource(path: string): Resource | undefined {
  return resources.find((resource) => resource.path === path);
}

export function resourceByPath(path: string): Resource {
  const resource = findResource(path);
  if (!resource) throw new Error(`Unknown resource ${path}`);
  return resource;
}

/** "fullName" -> "Full name": dashes become spaces, a space goes before each inner capital, lowercase, then capitalise. */
export function humanize(name: string): string {
  let out = "";
  for (let i = 0; i < name.length; i++) {
    const ch = name.charAt(i);
    if (ch === "-") out += " ";
    else if (i > 0 && ch >= "A" && ch <= "Z") out += " " + ch.toLowerCase();
    else out += ch.toLowerCase();
  }
  return out.charAt(0).toUpperCase() + out.slice(1);
}

export function fieldLabel(field: FieldDef): string {
  if (field.kind === "reference" && field.refTo) return humanize(resourceByPath(field.refTo).singular);
  return humanize(field.name);
}

export function filterFields(resource: Resource): FieldDef[] {
  return resource.fields.filter((field) => field.filter !== undefined);
}

export interface Column {
  name: string;
  label: string;
  field: FieldDef;
}

/** Every field as a column, then the id. The first column is the one that links to the detail page. */
export function columnsOf(resource: Resource, skip?: string): Column[] {
  const columns: Column[] = resource.fields
    .filter((field) => field.name !== skip)
    .map((field) => ({ name: field.name, label: fieldLabel(field), field }));
  columns.push({ name: "id", label: "Id", field: ID_FIELD });
  return columns;
}

export function displayOf(resource: Resource, row: Row): string {
  const value = row[resource.displayField];
  return value === undefined || value === null || value === "" ? String(row.id) : String(value);
}

/** What a value looks like in a table cell or on the detail page. */
export function formatValue(field: FieldDef, value: unknown, lookups: Lookups): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  const text = String(value);
  if (field.kind === "reference" && field.refTo) return lookups[field.refTo]?.get(text) ?? text;
  return text;
}
