/** What the UI knows about each resource: its fields, its actions and the child lists on its detail page. */

export type ResourceKey = "trucks" | "shipments" | "packages";
export type Kind = "text" | "number" | "bool" | "ref";

export interface FieldDef {
  name: string;
  kind: Kind;
  required?: boolean;
  /** For a reference: the resource whose id this holds. */
  ref?: ResourceKey;
  /** Shown but never sent: the server sets it. */
  serverSet?: boolean;
  /** Set once at creation: plain text on the edit page. */
  fixed?: boolean;
  filter?: boolean;
}

export interface ActionDef {
  name: string;
  label: string;
}

export interface ChildDef {
  path: ResourceKey;
  title: string;
  refField: string;
  addLabel?: string;
}

export interface ResourceDef {
  path: ResourceKey;
  title: string;
  singular: string;
  paginated: boolean;
  fields: FieldDef[];
  actions: ActionDef[];
  children: ChildDef[];
}

export type Row = { id: string } & Record<string, unknown>;

export const RESOURCES: Record<ResourceKey, ResourceDef> = {
  trucks: {
    path: "trucks",
    title: "Trucks",
    singular: "truck",
    paginated: false,
    fields: [
      { name: "plate", kind: "text", required: true },
      { name: "capacityKg", kind: "number", required: true },
      { name: "status", kind: "text", serverSet: true, filter: true },
      { name: "shipmentCount", kind: "number", serverSet: true },
    ],
    actions: [
      { name: "service", label: "Service" },
      { name: "release", label: "Release" },
    ],
    children: [{ path: "shipments", title: "Shipments", refField: "truckId", addLabel: "Plan shipment" }],
  },
  shipments: {
    path: "shipments",
    title: "Shipments",
    singular: "shipment",
    paginated: true,
    fields: [
      { name: "reference", kind: "text", required: true },
      { name: "origin", kind: "text", required: true },
      { name: "destination", kind: "text", required: true, filter: true },
      { name: "priority", kind: "text", filter: true },
      { name: "truckId", kind: "ref", ref: "trucks", required: true, filter: true },
      { name: "status", kind: "text", serverSet: true, filter: true },
      { name: "packageCount", kind: "number", serverSet: true },
      { name: "fragileCount", kind: "number", serverSet: true },
      { name: "totalWeightKg", kind: "number", serverSet: true },
      { name: "totalVolumeM3", kind: "number", serverSet: true },
    ],
    actions: [
      { name: "load", label: "Load" },
      { name: "depart", label: "Depart" },
      { name: "deliver", label: "Deliver" },
      { name: "refuse", label: "Refuse" },
      { name: "cancel", label: "Cancel" },
    ],
    children: [{ path: "packages", title: "Packages", refField: "shipmentId", addLabel: "Add package" }],
  },
  packages: {
    path: "packages",
    title: "Packages",
    singular: "package",
    paginated: false,
    fields: [
      { name: "label", kind: "text", required: true },
      { name: "shipmentId", kind: "ref", ref: "shipments", required: true, fixed: true, filter: true },
      { name: "weightKg", kind: "number", required: true },
      { name: "lengthCm", kind: "number", required: true },
      { name: "widthCm", kind: "number", required: true },
      { name: "heightCm", kind: "number", required: true },
      { name: "fragile", kind: "bool", filter: true },
      { name: "volumeM3", kind: "number", serverSet: true },
    ],
    actions: [],
    children: [],
  },
};

export const RESOURCE_KEYS: ResourceKey[] = ["trucks", "shipments", "packages"];

export function isResourceKey(value: string): value is ResourceKey {
  return (RESOURCE_KEYS as string[]).includes(value);
}

/** Field name to label: dashes become spaces, a space before each capital, lowercase, first letter capital. */
export function labelFor(name: string): string {
  let spaced = "";
  for (let i = 0; i < name.length; i++) {
    const c = name.charAt(i);
    if (c === "-") {
      spaced += " ";
      continue;
    }
    if (i > 0 && c >= "A" && c <= "Z") {
      spaced += " ";
    }
    spaced += c;
  }
  const lower = spaced.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function fieldLabel(field: FieldDef): string {
  if (field.kind === "ref" && field.ref) {
    return capitalise(RESOURCES[field.ref].singular);
  }
  return labelFor(field.name);
}

/** The field whose value names a row: its first required text field that is not a reference. */
export function displayField(res: ResourceDef): FieldDef | undefined {
  return res.fields.find((f) => f.required && f.kind === "text");
}

export function displayOf(res: ResourceDef, row: Row): string {
  const field = displayField(res);
  const value = field ? row[field.name] : undefined;
  return value === undefined || value === null || value === "" ? row.id : String(value);
}

/** The text a value shows as, in a table cell or on the detail page. */
export function valueText(
  field: FieldDef,
  row: Row,
  nameOf: (key: ResourceKey, id: string) => string,
): string {
  const value = row[field.name];
  if (value === undefined || value === null) {
    return "";
  }
  if (field.kind === "bool") {
    return value ? "Yes" : "No";
  }
  if (field.kind === "ref" && field.ref) {
    return nameOf(field.ref, String(value));
  }
  return String(value);
}
