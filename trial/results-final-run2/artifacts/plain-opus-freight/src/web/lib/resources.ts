import type { Row } from "./api";

export type ResourceKey = "trucks" | "shipments" | "packages";
export type FieldKind = "text" | "number" | "boolean" | "enum" | "ref";

export interface FieldDef {
  name: string;
  kind: FieldKind;
  required?: boolean;
  options?: readonly string[];
  ref?: ResourceKey;
  /** set by the server: shown, never edited */
  readOnly?: boolean;
  /** shown as a status badge */
  badge?: boolean;
}

export interface FilterDef {
  name: string;
  kind: "text" | "boolean";
}

export interface ChildDef {
  path: ResourceKey;
  /** the child's field that refers to the parent */
  via: string;
  url: (id: string) => string;
}

export interface ResourceDef {
  path: ResourceKey;
  singular: string;
  title: string;
  blurb: string;
  display: string;
  fields: FieldDef[];
  filters: FilterDef[];
  paginated: boolean;
  actions: string[];
  children: ChildDef[];
}

export const TRUCK_STATUSES = ["available", "on-route", "maintenance"] as const;
export const SHIPMENT_STATUSES = ["planned", "loading", "in-transit", "delivered", "refused", "cancelled"] as const;

export const resources: Record<ResourceKey, ResourceDef> = {
  trucks: {
    path: "trucks",
    singular: "truck",
    title: "Trucks",
    blurb: "The fleet: what each truck carries and where it is.",
    display: "plate",
    fields: [
      { name: "plate", kind: "text", required: true },
      { name: "capacityKg", kind: "number", required: true },
      { name: "status", kind: "enum", options: TRUCK_STATUSES, readOnly: true, badge: true },
      { name: "shipmentCount", kind: "number", readOnly: true },
    ],
    filters: [{ name: "status", kind: "text" }],
    paginated: false,
    actions: ["service", "release"],
    children: [{ path: "shipments", via: "truckId", url: (id) => `/trucks/${id}/shipments` }],
  },
  shipments: {
    path: "shipments",
    singular: "shipment",
    title: "Shipments",
    blurb: "Plan, load and send out shipments.",
    display: "reference",
    fields: [
      { name: "reference", kind: "text", required: true },
      { name: "origin", kind: "text", required: true },
      { name: "destination", kind: "text", required: true },
      { name: "priority", kind: "enum", options: ["standard", "express"] },
      { name: "truckId", kind: "ref", ref: "trucks", required: true },
      { name: "status", kind: "enum", options: SHIPMENT_STATUSES, readOnly: true, badge: true },
      { name: "packageCount", kind: "number", readOnly: true },
      { name: "fragileCount", kind: "number", readOnly: true },
      { name: "totalWeightKg", kind: "number", readOnly: true },
      { name: "totalVolumeM3", kind: "number", readOnly: true },
    ],
    filters: [
      { name: "status", kind: "text" },
      { name: "priority", kind: "text" },
      { name: "destination", kind: "text" },
      { name: "truckId", kind: "text" },
    ],
    paginated: true,
    actions: ["load", "depart", "deliver", "refuse", "cancel"],
    children: [{ path: "packages", via: "shipmentId", url: (id) => `/shipments/${id}/packages` }],
  },
  packages: {
    path: "packages",
    singular: "package",
    title: "Packages",
    blurb: "Everything that goes on a truck, box by box.",
    display: "label",
    fields: [
      { name: "shipmentId", kind: "ref", ref: "shipments", required: true },
      { name: "label", kind: "text", required: true },
      { name: "weightKg", kind: "number", required: true },
      { name: "lengthCm", kind: "number", required: true },
      { name: "widthCm", kind: "number", required: true },
      { name: "heightCm", kind: "number", required: true },
      { name: "fragile", kind: "boolean" },
      { name: "volumeM3", kind: "number", readOnly: true },
    ],
    filters: [
      { name: "shipmentId", kind: "text" },
      { name: "fragile", kind: "boolean" },
    ],
    paginated: false,
    actions: [],
    children: [],
  },
};

export const resourceOrder: ResourceKey[] = ["trucks", "shipments", "packages"];

export function isResource(key: string): key is ResourceKey {
  return key in resources;
}

/** `fullName` -> `Full name`, `on-route` -> `On route`. */
export function humanize(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function fieldLabel(res: ResourceDef, name: string): string {
  const f = res.fields.find((x) => x.name === name);
  if (f?.kind === "ref" && f.ref) return humanize(resources[f.ref].singular);
  return humanize(name);
}

export function displayOf(path: ResourceKey, row: Row | undefined): string {
  if (!row) return "";
  const v = row[resources[path].display];
  return typeof v === "string" && v ? v : row.id;
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return String(v);
  return String(v);
}
