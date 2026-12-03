import { labelOf } from "./lib/utils";

export type ResourceKey = "trucks" | "shipments" | "packages";
export type FieldKind = "text" | "number" | "boolean" | "ref" | "enum";

export interface FieldDef {
  name: string;
  kind: FieldKind;
  required?: boolean;
  /** Set by the server; shown, never edited. */
  computed?: boolean;
  ref?: ResourceKey;
  options?: string[];
}

export interface ChildDef {
  path: ResourceKey;
  parentField: string;
}

export interface ResourceDef {
  path: ResourceKey;
  singular: string;
  title: string;
  display: string;
  fields: FieldDef[];
  /** Column order on tables (all fields). */
  columns: string[];
  filters: string[];
  paginated: boolean;
  actions: string[];
  children: ChildDef[];
}

export const RESOURCES: Record<ResourceKey, ResourceDef> = {
  trucks: {
    path: "trucks",
    singular: "truck",
    title: "Trucks",
    display: "plate",
    fields: [
      { name: "plate", kind: "text", required: true },
      { name: "capacityKg", kind: "number", required: true },
      { name: "status", kind: "text", computed: true },
      { name: "shipmentCount", kind: "number", computed: true },
    ],
    columns: ["plate", "capacityKg", "status", "shipmentCount"],
    filters: ["status"],
    paginated: false,
    actions: ["service", "release"],
    children: [{ path: "shipments", parentField: "truckId" }],
  },
  shipments: {
    path: "shipments",
    singular: "shipment",
    title: "Shipments",
    display: "reference",
    fields: [
      { name: "reference", kind: "text", required: true },
      { name: "origin", kind: "text", required: true },
      { name: "destination", kind: "text", required: true },
      { name: "priority", kind: "enum", options: ["standard", "express"] },
      { name: "truckId", kind: "ref", ref: "trucks", required: true },
      { name: "status", kind: "text", computed: true },
      { name: "packageCount", kind: "number", computed: true },
      { name: "fragileCount", kind: "number", computed: true },
      { name: "totalWeightKg", kind: "number", computed: true },
      { name: "totalVolumeM3", kind: "number", computed: true },
    ],
    columns: [
      "reference",
      "origin",
      "destination",
      "priority",
      "truckId",
      "status",
      "packageCount",
      "fragileCount",
      "totalWeightKg",
      "totalVolumeM3",
    ],
    filters: ["status", "priority", "destination", "truckId"],
    paginated: true,
    actions: ["load", "depart", "deliver", "refuse", "cancel"],
    children: [{ path: "packages", parentField: "shipmentId" }],
  },
  packages: {
    path: "packages",
    singular: "package",
    title: "Packages",
    display: "label",
    fields: [
      { name: "shipmentId", kind: "ref", ref: "shipments", required: true },
      { name: "label", kind: "text", required: true },
      { name: "weightKg", kind: "number", required: true },
      { name: "lengthCm", kind: "number", required: true },
      { name: "widthCm", kind: "number", required: true },
      { name: "heightCm", kind: "number", required: true },
      { name: "fragile", kind: "boolean" },
      { name: "volumeM3", kind: "number", computed: true },
    ],
    columns: ["label", "shipmentId", "weightKg", "lengthCm", "widthCm", "heightCm", "fragile", "volumeM3"],
    filters: ["shipmentId", "fragile"],
    paginated: false,
    actions: [],
    children: [],
  },
};

export const ORDER: ResourceKey[] = ["trucks", "shipments", "packages"];
export const PAGE_SIZE = 15;

export function isResource(key: string | undefined): key is ResourceKey {
  return key === "trucks" || key === "shipments" || key === "packages";
}

export function fieldOf(def: ResourceDef, name: string): FieldDef {
  const f = def.fields.find((x) => x.name === name);
  if (!f) throw new Error(`unknown field ${name}`);
  return f;
}

export function fieldLabel(field: FieldDef): string {
  if (field.kind === "ref" && field.ref) return labelOf(RESOURCES[field.ref].singular);
  return labelOf(field.name);
}
