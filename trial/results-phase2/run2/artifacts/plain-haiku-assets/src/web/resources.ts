import type { z } from "zod";
import { create } from "zustand";
import { DEPARTMENTS, personInput } from "../shared/people.ts";
import { LAPTOP_STATUSES, laptopInput } from "../shared/laptops.ts";
import { licenceInput } from "../shared/licences.ts";
import { seatInput } from "../shared/seats.ts";

export interface Field {
  name: string;
  kind: "text" | "email" | "number" | "date" | "select";
  required?: boolean;
  options?: readonly string[];
  ref?: string; // the resource path this id refers to
}

export interface Filter {
  name: string;
  label: string;
  kind: "select" | "range" | "ref";
  keys: string[]; // query parameter names; a range has [from, to]
  options?: readonly string[];
  ref?: string;
}

export interface Child {
  path: string;
  columns: string[];
}

export interface Def {
  path: string;
  singular: string;
  fields: Field[]; // form controls, in order
  shown: string[]; // table columns and detail rows, in order
  labels: Record<string, string>; // overrides for reference fields
  refs: Record<string, string>; // field name -> referred resource path
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  moves: { name: string; label: string }[];
  filters: Filter[];
  search: boolean;
  paged: boolean;
  children: Child[];
  schema: z.ZodType;
}

export const PAGE_SIZE = 20;

export const DEFS: Def[] = [
  {
    path: "people",
    singular: "person",
    fields: [
      { name: "fullName", kind: "text", required: true },
      { name: "email", kind: "email", required: true },
      { name: "department", kind: "select", required: true, options: DEPARTMENTS },
    ],
    shown: ["fullName", "email", "department", "laptopCount", "seatCount"],
    labels: {},
    refs: {},
    canCreate: true,
    canEdit: true,
    canDelete: true,
    moves: [],
    filters: [
      { name: "department", label: "Department", kind: "select", keys: ["department"], options: DEPARTMENTS },
    ],
    search: false,
    paged: false,
    children: [{ path: "laptops", columns: ["serial", "model", "status"] }],
    schema: personInput,
  },
  {
    path: "laptops",
    singular: "laptop",
    fields: [
      { name: "serial", kind: "text", required: true },
      { name: "model", kind: "text", required: true },
      { name: "purchasedOn", kind: "date", required: true },
      { name: "warrantyEnds", kind: "date", required: true },
      { name: "assignedToId", kind: "select", ref: "people" },
    ],
    shown: ["serial", "model", "purchasedOn", "warrantyEnds", "assignedToId", "status"],
    labels: { assignedToId: "Person" },
    refs: { assignedToId: "people" },
    canCreate: true,
    canEdit: true,
    canDelete: true,
    moves: [
      { name: "repair", label: "Repair" },
      { name: "repaired", label: "Repaired" },
      { name: "retire", label: "Retire" },
    ],
    filters: [
      { name: "status", label: "Status", kind: "select", keys: ["status"], options: LAPTOP_STATUSES },
      { name: "warrantyEnds", label: "Warranty ends", kind: "range", keys: ["warrantyEnds.gte", "warrantyEnds.lt"] },
    ],
    search: true,
    paged: true,
    children: [],
    schema: laptopInput,
  },
  {
    path: "licences",
    singular: "licence",
    fields: [
      { name: "product", kind: "text", required: true },
      { name: "vendorUrl", kind: "text" },
      { name: "seats", kind: "number", required: true },
      { name: "expiresOn", kind: "date" },
    ],
    shown: ["product", "vendorUrl", "seats", "expiresOn", "seatsUsed"],
    labels: {},
    refs: {},
    canCreate: true,
    canEdit: true,
    canDelete: true,
    moves: [],
    filters: [],
    search: false,
    paged: false,
    children: [{ path: "licence-seats", columns: ["personId"] }],
    schema: licenceInput,
  },
  {
    path: "licence-seats",
    singular: "seat",
    fields: [
      { name: "licenceId", kind: "select", required: true, ref: "licences" },
      { name: "personId", kind: "select", required: true, ref: "people" },
    ],
    shown: ["licenceId", "personId"],
    labels: { licenceId: "Licence", personId: "Person" },
    refs: { licenceId: "licences", personId: "people" },
    canCreate: true,
    canEdit: false,
    canDelete: true,
    moves: [],
    filters: [
      { name: "licenceId", label: "Licence", kind: "ref", keys: ["licenceId"], ref: "licences" },
      { name: "personId", label: "Person", kind: "ref", keys: ["personId"], ref: "people" },
    ],
    search: false,
    paged: false,
    children: [],
    schema: seatInput,
  },
];

export const DEF_BY_PATH: Record<string, Def> = Object.fromEntries(DEFS.map((d) => [d.path, d]));

// Labels come from the JSON name: fullName -> "Full name".
export function labelOf(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function labelFor(def: Def, name: string): string {
  return def.labels[name] ?? labelOf(name);
}

// Form and filter drafts: one small store per resource page.
interface Draft {
  values: Record<string, string>;
  setValue: (key: string, value: string) => void;
  replace: (values: Record<string, string>) => void;
}

function createDraft() {
  return create<Draft>()((set) => ({
    values: {},
    setValue: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
    replace: (values) => set({ values }),
  }));
}

export const draftStores: Record<string, ReturnType<typeof createDraft>> = Object.fromEntries(
  DEFS.map((d) => [d.path, createDraft()]),
);
