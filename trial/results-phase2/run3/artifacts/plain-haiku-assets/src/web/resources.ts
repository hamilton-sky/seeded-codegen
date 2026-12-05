import type { ZodType } from "zod";
import { laptopInput } from "../shared/laptops.ts";
import { licenceInput } from "../shared/licences.ts";
import { DEPARTMENTS, personInput } from "../shared/people.ts";
import { seatInput } from "../shared/seats.ts";

export type Row = Record<string, any> & { id: string };

export interface FieldDef {
  name: string;
  kind: "text" | "email" | "date" | "int" | "url" | "enum" | "ref";
  required?: boolean;
  optional?: boolean;
  options?: readonly string[];
  ref?: string;
  server?: boolean; // set by the server: shown, never sent
}

export type FilterDef =
  | { kind: "text"; name: string }
  | { kind: "range"; name: string; minParam: string; maxParam: string };

export interface ChildDef {
  path: string;
  fields: FieldDef[];
  listUrl: (id: string) => string;
}

export interface ActionDef {
  name: string;
  label: string;
}

export interface ResourceDef {
  path: string;
  singular: string;
  title: string;
  display: string; // the field that names a row (or "id")
  fields: FieldDef[];
  schema: ZodType;
  paged: boolean;
  search: boolean;
  filters: FilterDef[];
  canEdit: boolean;
  canDelete: boolean;
  actions: ActionDef[];
  children: ChildDef[];
}

const laptopFields: FieldDef[] = [
  { name: "serial", kind: "text", required: true },
  { name: "model", kind: "text", required: true },
  { name: "purchasedOn", kind: "date", required: true },
  { name: "warrantyEnds", kind: "date", required: true },
  { name: "assignedToId", kind: "ref", ref: "people", optional: true },
  { name: "status", kind: "text", server: true },
];

export const RESOURCES: ResourceDef[] = [
  {
    path: "people",
    singular: "person",
    title: "People",
    display: "fullName",
    fields: [
      { name: "fullName", kind: "text", required: true },
      { name: "email", kind: "email", required: true },
      { name: "department", kind: "enum", required: true, options: DEPARTMENTS },
      { name: "laptopCount", kind: "int", server: true },
      { name: "seatCount", kind: "int", server: true },
    ],
    schema: personInput,
    paged: false,
    search: false,
    filters: [{ kind: "text", name: "department" }],
    canEdit: true,
    canDelete: true,
    actions: [],
    children: [
      {
        path: "laptops",
        fields: laptopFields.filter((f) => f.name !== "assignedToId"),
        listUrl: (id) => `/people/${id}/laptops`,
      },
    ],
  },
  {
    path: "laptops",
    singular: "laptop",
    title: "Laptops",
    display: "serial",
    fields: laptopFields,
    schema: laptopInput,
    paged: true,
    search: true,
    filters: [
      { kind: "text", name: "status" },
      { kind: "text", name: "assignedToId" },
      { kind: "range", name: "warrantyEnds", minParam: "warrantyEnds.gte", maxParam: "warrantyEnds.lt" },
    ],
    canEdit: true,
    canDelete: true,
    actions: [
      { name: "repair", label: "Repair" },
      { name: "repaired", label: "Repaired" },
      { name: "retire", label: "Retire" },
    ],
    children: [],
  },
  {
    path: "licences",
    singular: "licence",
    title: "Licences",
    display: "product",
    fields: [
      { name: "product", kind: "text", required: true },
      { name: "vendorUrl", kind: "url", optional: true },
      { name: "seats", kind: "int", required: true },
      { name: "expiresOn", kind: "date", optional: true },
      { name: "seatsUsed", kind: "int", server: true },
    ],
    schema: licenceInput,
    paged: false,
    search: false,
    filters: [],
    canEdit: true,
    canDelete: true,
    actions: [],
    children: [
      {
        path: "licence-seats",
        fields: [{ name: "personId", kind: "ref", ref: "people" }],
        listUrl: (id) => `/licences/${id}/licence-seats`,
      },
    ],
  },
  {
    path: "licence-seats",
    singular: "licence seat",
    title: "Seats",
    display: "id",
    fields: [
      { name: "licenceId", kind: "ref", ref: "licences", required: true },
      { name: "personId", kind: "ref", ref: "people", required: true },
    ],
    schema: seatInput,
    paged: false,
    search: false,
    filters: [
      { kind: "text", name: "licenceId" },
      { kind: "text", name: "personId" },
    ],
    canEdit: false,
    canDelete: true,
    actions: [],
    children: [],
  },
];

export function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function singularOf(path: string): string {
  return RESOURCES.find((r) => r.path === path)?.singular ?? path;
}

// "fullName" -> "Full name"; a reference is labelled with the referred resource's singular name.
export function fieldLabel(f: FieldDef): string {
  if (f.kind === "ref" && f.ref) return capitalise(singularOf(f.ref));
  return capitalise(f.name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase());
}

export type RefMaps = Record<string, Map<string, string>>;

export function cellText(f: FieldDef, v: unknown, refs: RefMaps): string {
  if (v === null || v === undefined || v === "") return "";
  if (f.kind === "ref" && f.ref) return refs[f.ref]?.get(String(v)) ?? String(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

export interface FilterControl {
  key: string; // the URL query key and the draft key
  param: string; // the API query parameter
  label: string;
  type: "text" | "search" | "date";
  testid: string;
}

export function filterControls(res: ResourceDef): FilterControl[] {
  const out: FilterControl[] = [];
  for (const f of res.filters) {
    const field: FieldDef = res.fields.find((x) => x.name === f.name) ?? { name: f.name, kind: "text" };
    const label = fieldLabel(field);
    if (f.kind === "range") {
      out.push({ key: `${f.name}-min`, param: f.minParam, label: `${label} from`, type: "date", testid: `${res.path}-filter-${f.name}-min` });
      out.push({ key: `${f.name}-max`, param: f.maxParam, label: `${label} to`, type: "date", testid: `${res.path}-filter-${f.name}-max` });
    } else {
      out.push({ key: f.name, param: f.name, label, type: "text", testid: `${res.path}-filter-${f.name}` });
    }
  }
  if (res.search) {
    out.unshift({ key: "q", param: "q", label: "Search", type: "search", testid: `${res.path}-search` });
  }
  return out;
}

// Form values (strings) to the JSON the API takes.
export function toPayload(res: ResourceDef, values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of res.fields) {
    if (f.server) continue;
    const v = values[f.name] ?? "";
    if (f.kind === "int") out[f.name] = /^\s*-?\d+\s*$/.test(v) ? Number(v) : v;
    else if (v === "" && f.optional) out[f.name] = null;
    else out[f.name] = v;
  }
  return out;
}

export function fromRow(res: ResourceDef, row: Row): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of res.fields) {
    if (f.server) continue;
    const v = row[f.name];
    out[f.name] = v === null || v === undefined ? "" : String(v);
  }
  return out;
}
