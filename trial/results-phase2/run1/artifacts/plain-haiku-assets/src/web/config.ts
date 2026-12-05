import type { z } from "zod";
import { personCreate } from "../shared/people.ts";
import { laptopCreate } from "../shared/laptops.ts";
import { licenceCreate } from "../shared/licences.ts";
import { DEPARTMENTS, LAPTOP_STATUSES } from "../shared/rules.ts";

export type ResourcePath = "people" | "laptops" | "licences";

export type FieldDef = {
  name: string;
  kind: "text" | "email" | "number" | "enum" | "ref" | "computed";
  options?: readonly string[];
  ref?: ResourcePath;
  optional?: boolean;
};

export type FilterDef = {
  key: string; // URL parameter and API query name
  label: string;
  control: "search" | "text" | "select";
  testid: string; // full data-testid
  options?: readonly string[];
  ref?: ResourcePath;
};

export type ResourceDef = {
  path: ResourcePath;
  singular: string;
  nameField: string;
  fields: FieldDef[];
  columns: string[];
  form: string[];
  filters: FilterDef[];
  paged: boolean;
  schema: z.ZodType;
};

const REF_LABEL: Record<ResourcePath, string> = {
  people: "Person",
  laptops: "Laptop",
  licences: "Licence",
};

/** A JSON field name as a label: fullName -> Full name. */
export function labelOf(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/([A-Z])/g, " $1").toLowerCase().trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function fieldLabel(f: FieldDef): string {
  return f.ref ? REF_LABEL[f.ref] : labelOf(f.name);
}

export const PAGE_SIZE = 20;

export const RESOURCES: Record<ResourcePath, ResourceDef> = {
  people: {
    path: "people",
    singular: "person",
    nameField: "fullName",
    fields: [
      { name: "fullName", kind: "text" },
      { name: "email", kind: "email" },
      { name: "department", kind: "enum", options: DEPARTMENTS },
      { name: "laptopCount", kind: "computed" },
      { name: "seatCount", kind: "computed" },
    ],
    columns: ["fullName", "email", "department", "laptopCount", "seatCount"],
    form: ["fullName", "email", "department"],
    filters: [
      {
        key: "department",
        label: "Department",
        control: "select",
        testid: "people-filter-department",
        options: DEPARTMENTS,
      },
    ],
    paged: false,
    schema: personCreate,
  },
  laptops: {
    path: "laptops",
    singular: "laptop",
    nameField: "serial",
    fields: [
      { name: "serial", kind: "text" },
      { name: "model", kind: "text" },
      { name: "purchasedOn", kind: "text" },
      { name: "warrantyEnds", kind: "text" },
      { name: "assignedToId", kind: "ref", ref: "people", optional: true },
      { name: "status", kind: "computed", options: LAPTOP_STATUSES },
    ],
    columns: ["serial", "model", "purchasedOn", "warrantyEnds", "assignedToId", "status"],
    form: ["serial", "model", "purchasedOn", "warrantyEnds", "assignedToId"],
    filters: [
      { key: "q", label: "Search", control: "search", testid: "laptops-search" },
      { key: "status", label: "Status", control: "select", testid: "laptops-filter-status", options: LAPTOP_STATUSES },
      { key: "assignedToId", label: "Person", control: "select", testid: "laptops-filter-assignedToId", ref: "people" },
      { key: "warrantyEnds.gte", label: "Warranty ends from", control: "text", testid: "laptops-filter-warrantyEnds-min" },
      { key: "warrantyEnds.lt", label: "Warranty ends to", control: "text", testid: "laptops-filter-warrantyEnds-max" },
    ],
    paged: true,
    schema: laptopCreate,
  },
  licences: {
    path: "licences",
    singular: "licence",
    nameField: "product",
    fields: [
      { name: "product", kind: "text" },
      { name: "vendorUrl", kind: "text", optional: true },
      { name: "seats", kind: "number" },
      { name: "seatsUsed", kind: "computed" },
      { name: "expiresOn", kind: "text", optional: true },
    ],
    columns: ["product", "vendorUrl", "seats", "seatsUsed", "expiresOn"],
    form: ["product", "vendorUrl", "seats", "expiresOn"],
    filters: [],
    paged: false,
    schema: licenceCreate,
  },
};

export const RESOURCE_LIST: ResourcePath[] = ["people", "laptops", "licences"];

export const LAPTOP_ACTIONS = [
  { action: "repair", label: "Repair" },
  { action: "repaired", label: "Repaired" },
  { action: "retire", label: "Retire" },
] as const;

export function fieldOf(def: ResourceDef, name: string): FieldDef {
  const f = def.fields.find((x) => x.name === name);
  if (!f) throw new Error(`no field ${name} on ${def.path}`);
  return f;
}
