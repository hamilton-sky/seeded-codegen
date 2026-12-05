import type { z } from "zod";
import { departments, personCreate, personPatch } from "../shared/people.ts";
import { laptopCreate, laptopPatch } from "../shared/laptops.ts";
import { licenceCreate, licencePatch } from "../shared/licences.ts";
import { licenceSeatCreate } from "../shared/licenceSeats.ts";

export type FieldKind = "text" | "email" | "number" | "date" | "enum" | "ref";

export type FieldDef = {
  name: string;
  label: string;
  kind: FieldKind;
  /** Optional fields may be left empty. */
  optional?: boolean;
  options?: readonly string[];
  ref?: ResourcePath;
  /** Set by the server: shown, never in a form. */
  computed?: boolean;
};

export type FilterDef = { name: string; label: string; range?: boolean };

export type ResourcePath = "people" | "laptops" | "licences" | "licence-seats";

export type ChildList = { path: ResourcePath; url: (id: string) => string; omit: string; title: string };

export type ResourceDef = {
  path: ResourcePath;
  title: string;
  singular: string;
  displayField?: string;
  fields: FieldDef[];
  filters: FilterDef[];
  search?: boolean;
  paginated?: boolean;
  editable: boolean;
  createSchema: z.ZodType;
  patchSchema?: z.ZodType;
  actions?: { name: string; label: string }[];
  children?: ChildList[];
  /** Who may create: "anyone" or "it". */
  createBy: "anyone" | "it";
};

export const PAGE_SIZE = 20;

export const resources: ResourceDef[] = [
  {
    path: "people",
    title: "People",
    singular: "Person",
    displayField: "fullName",
    fields: [
      { name: "fullName", label: "Full name", kind: "text" },
      { name: "email", label: "Email", kind: "email" },
      { name: "department", label: "Department", kind: "enum", options: departments },
      { name: "laptopCount", label: "Laptop count", kind: "number", computed: true },
      { name: "seatCount", label: "Seat count", kind: "number", computed: true },
    ],
    filters: [{ name: "department", label: "Department" }],
    editable: true,
    createSchema: personCreate,
    patchSchema: personPatch,
    createBy: "anyone",
    children: [
      { path: "laptops", url: (id) => `/people/${id}/laptops`, omit: "assignedToId", title: "Laptops" },
      {
        path: "licence-seats",
        url: (id) => `/licence-seats?personId=${encodeURIComponent(id)}`,
        omit: "personId",
        title: "Software seats",
      },
    ],
  },
  {
    path: "laptops",
    title: "Laptops",
    singular: "Laptop",
    displayField: "serial",
    fields: [
      { name: "serial", label: "Serial", kind: "text" },
      { name: "model", label: "Model", kind: "text" },
      { name: "purchasedOn", label: "Purchased on", kind: "date" },
      { name: "warrantyEnds", label: "Warranty ends", kind: "date" },
      { name: "assignedToId", label: "Person", kind: "ref", ref: "people", optional: true },
      { name: "status", label: "Status", kind: "text", computed: true },
    ],
    filters: [
      { name: "status", label: "Status" },
      { name: "assignedToId", label: "Person" },
      { name: "warrantyEnds", label: "Warranty ends", range: true },
    ],
    search: true,
    paginated: true,
    editable: true,
    createSchema: laptopCreate,
    patchSchema: laptopCreate,
    createBy: "it",
    actions: [
      { name: "repair", label: "Repair" },
      { name: "repaired", label: "Repaired" },
      { name: "retire", label: "Retire" },
    ],
  },
  {
    path: "licences",
    title: "Licences",
    singular: "Licence",
    displayField: "product",
    fields: [
      { name: "product", label: "Product", kind: "text" },
      { name: "vendorUrl", label: "Vendor url", kind: "text", optional: true },
      { name: "seats", label: "Seats", kind: "number" },
      { name: "expiresOn", label: "Expires on", kind: "date", optional: true },
      { name: "seatsUsed", label: "Seats used", kind: "number", computed: true },
    ],
    filters: [],
    editable: true,
    createSchema: licenceCreate,
    patchSchema: licencePatch,
    createBy: "it",
    children: [
      {
        path: "licence-seats",
        url: (id) => `/licences/${id}/licence-seats`,
        omit: "licenceId",
        title: "Seats in use",
      },
    ],
  },
  {
    path: "licence-seats",
    title: "Licence seats",
    singular: "Licence seat",
    fields: [
      { name: "licenceId", label: "Licence", kind: "ref", ref: "licences" },
      { name: "personId", label: "Person", kind: "ref", ref: "people" },
    ],
    filters: [
      { name: "licenceId", label: "Licence" },
      { name: "personId", label: "Person" },
    ],
    editable: false,
    createSchema: licenceSeatCreate,
    createBy: "it",
  },
];

export function resourceOf(path: string): ResourceDef | undefined {
  return resources.find((r) => r.path === path);
}

export type Row = Record<string, unknown> & { id: string };
