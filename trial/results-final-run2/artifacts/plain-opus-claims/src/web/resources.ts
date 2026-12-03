import type { ZodType } from "zod";
import { PRODUCTS, policyCreateSchema, policyPatchSchema } from "../shared/policies.ts";
import { CAUSES, CLAIM_MOVES, claimCreateSchema, claimPatchSchema } from "../shared/claims.ts";
import { claimItemCreateSchema, claimItemPatchSchema } from "../shared/claim-items.ts";
import { RECOMMENDATIONS, assessmentCreateSchema } from "../shared/assessments.ts";
import { api } from "./api.ts";

export type ResourceKey = "policies" | "claims" | "claim-items" | "assessments";
export type FieldKind = "text" | "longtext" | "int" | "number" | "enum" | "ref" | "date" | "computed";

export type FieldDef = {
  name: string;
  kind: FieldKind;
  options?: readonly string[];
  ref?: ResourceKey;
  required?: boolean;
  /** Fixed once the row is created: plain text on the edit page. */
  fixed?: boolean;
};

export type ChildDef = { resource: ResourceKey; parentField: string; addLabel?: string };

export type ResourceDef = {
  key: ResourceKey;
  path: ResourceKey;
  singular: string;
  plural: string;
  fields: FieldDef[];
  displayField: string | null;
  filters: string[];
  paginated: boolean;
  canEdit: boolean;
  canDelete: boolean;
  createSchema: ZodType;
  patchSchema: ZodType | null;
  children: ChildDef[];
  actions: readonly string[];
};

export type Row = { id: string; [field: string]: unknown };

export const RESOURCES: Record<ResourceKey, ResourceDef> = {
  policies: {
    key: "policies",
    path: "policies",
    singular: "policy",
    plural: "Policies",
    fields: [
      { name: "number", kind: "text", required: true },
      { name: "holder", kind: "text", required: true },
      { name: "product", kind: "enum", options: PRODUCTS, required: true },
      { name: "coverageLimit", kind: "number", required: true },
      { name: "claimCount", kind: "computed" },
    ],
    displayField: "number",
    filters: ["product"],
    paginated: false,
    canEdit: true,
    canDelete: true,
    createSchema: policyCreateSchema,
    patchSchema: policyPatchSchema,
    children: [{ resource: "claims", parentField: "policyId", addLabel: "Open a claim" }],
    actions: [],
  },
  claims: {
    key: "claims",
    path: "claims",
    singular: "claim",
    plural: "Claims",
    fields: [
      { name: "policyId", kind: "ref", ref: "policies", required: true, fixed: true },
      { name: "summary", kind: "longtext", required: true },
      { name: "cause", kind: "enum", options: CAUSES, required: true },
      { name: "incidentDate", kind: "date", required: true },
      { name: "fileBy", kind: "date" },
      { name: "status", kind: "computed" },
      { name: "claimantId", kind: "computed" },
      { name: "itemCount", kind: "computed" },
      { name: "claimedTotal", kind: "computed" },
      { name: "assessmentCount", kind: "computed" },
    ],
    displayField: "summary",
    filters: ["status", "cause", "policyId"],
    paginated: true,
    canEdit: true,
    canDelete: true,
    createSchema: claimCreateSchema,
    patchSchema: claimPatchSchema,
    children: [
      { resource: "claim-items", parentField: "claimId", addLabel: "Add an item" },
      { resource: "assessments", parentField: "claimId", addLabel: "Write an assessment" },
    ],
    actions: CLAIM_MOVES,
  },
  "claim-items": {
    key: "claim-items",
    path: "claim-items",
    singular: "claim item",
    plural: "Claim items",
    fields: [
      { name: "claimId", kind: "ref", ref: "claims", required: true, fixed: true },
      { name: "description", kind: "longtext", required: true },
      { name: "quantity", kind: "int", required: true },
      { name: "unitPrice", kind: "number", required: true },
      { name: "amount", kind: "computed" },
      { name: "addedBy", kind: "computed" },
    ],
    displayField: "description",
    filters: [],
    paginated: false,
    canEdit: true,
    canDelete: true,
    createSchema: claimItemCreateSchema,
    patchSchema: claimItemPatchSchema,
    children: [],
    actions: [],
  },
  assessments: {
    key: "assessments",
    path: "assessments",
    singular: "assessment",
    plural: "Assessments",
    fields: [
      { name: "claimId", kind: "ref", ref: "claims", required: true, fixed: true },
      { name: "recommendation", kind: "enum", options: RECOMMENDATIONS, required: true },
      { name: "amount", kind: "number", required: true },
      { name: "note", kind: "text" },
      { name: "adjusterId", kind: "computed" },
    ],
    displayField: null,
    filters: ["recommendation"],
    paginated: false,
    canEdit: false,
    canDelete: true,
    createSchema: assessmentCreateSchema,
    patchSchema: null,
    children: [],
    actions: [],
  },
};

export const RESOURCE_ORDER: ResourceKey[] = ["policies", "claims", "claim-items", "assessments"];

export function isResourceKey(s: string | undefined): s is ResourceKey {
  return !!s && (RESOURCE_ORDER as string[]).includes(s);
}

/** `fullName` → `Full name`, `claim-items` → `Claim items`. */
export function humanize(name: string): string {
  const s = name
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fieldLabel(field: FieldDef): string {
  if (field.kind === "ref" && field.ref) return humanize(RESOURCES[field.ref].singular);
  return humanize(field.name);
}

export function displayOf(def: ResourceDef, row: Row): string {
  if (!def.displayField) return row.id;
  const v = row[def.displayField];
  return v === null || v === undefined || v === "" ? row.id : String(v);
}

export type Lookups = Partial<Record<ResourceKey, Map<string, string>>>;

export function formatValue(field: FieldDef, value: unknown, lookups: Lookups): string {
  if (value === null || value === undefined || value === "") return "";
  if (field.kind === "ref" && field.ref) return lookups[field.ref]?.get(String(value)) ?? String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function refKeysOf(def: ResourceDef, omit?: string): ResourceKey[] {
  const keys = new Set<ResourceKey>();
  for (const f of def.fields) if (f.kind === "ref" && f.ref && f.name !== omit) keys.add(f.ref);
  return [...keys];
}

export function formFields(def: ResourceDef): FieldDef[] {
  return def.fields.filter((f) => f.kind !== "computed");
}

export type ListResult = { items: Row[]; total: number };

export async function fetchList(def: ResourceDef, params: URLSearchParams): Promise<ListResult> {
  const qs = params.toString();
  const data = await api<Row[] | ListResult>("GET", `/${def.path}${qs ? `?${qs}` : ""}`);
  return Array.isArray(data) ? { items: data, total: data.length } : data;
}

export async function fetchAll(def: ResourceDef): Promise<Row[]> {
  const params = new URLSearchParams();
  if (def.paginated) params.set("limit", "1000");
  return (await fetchList(def, params)).items;
}
