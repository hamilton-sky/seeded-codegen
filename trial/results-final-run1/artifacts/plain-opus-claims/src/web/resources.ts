import type { z } from "zod";
import { policyCreateSchema, policyUpdateSchema, PRODUCTS } from "../shared/policies.ts";
import { CAUSES, CLAIM_STATUSES, claimCreateSchema, claimUpdateSchema } from "../shared/claims.ts";
import { claimItemCreateSchema, claimItemUpdateSchema } from "../shared/claim-items.ts";
import { assessmentCreateSchema, RECOMMENDATIONS } from "../shared/assessments.ts";

export type ResourcePath = "policies" | "claims" | "claim-items" | "assessments";

export type FieldKind = "text" | "longtext" | "number" | "integer" | "date" | "enum" | "ref";

export type FieldDef = {
  name: string;
  kind: FieldKind;
  ref?: ResourcePath;
  options?: readonly string[];
  optional?: boolean;
  /** Shown in the forms (false for fields the server sets). */
  input: boolean;
  /** Fixed once created: plain text on the edit page. */
  fixed?: boolean;
  hint?: string;
};

export type ChildDef = { path: ResourcePath; parentField: string };

export type ResourceDef = {
  path: ResourcePath;
  singular: string;
  title: string;
  fields: FieldDef[];
  display: string;
  filters: string[];
  paginated: boolean;
  canEdit: boolean;
  canDelete: boolean;
  createSchema: z.ZodType;
  updateSchema?: z.ZodType;
  actions: string[];
  children: ChildDef[];
  blurb: string;
};

export const RESOURCES: Record<ResourcePath, ResourceDef> = {
  policies: {
    path: "policies",
    singular: "policy",
    title: "Policies",
    blurb: "Car, home and travel policies we hold for our customers.",
    fields: [
      { name: "number", kind: "text", input: true },
      { name: "holder", kind: "text", input: true },
      { name: "product", kind: "enum", options: PRODUCTS, input: true },
      { name: "coverageLimit", kind: "number", input: true },
      { name: "claimCount", kind: "integer", input: false },
    ],
    display: "number",
    filters: ["product"],
    paginated: false,
    canEdit: true,
    canDelete: true,
    createSchema: policyCreateSchema,
    updateSchema: policyUpdateSchema,
    actions: [],
    children: [{ path: "claims", parentField: "policyId" }],
  },
  claims: {
    path: "claims",
    singular: "claim",
    title: "Claims",
    blurb: "What our customers ask us to cover, from draft to payout.",
    fields: [
      { name: "policyId", kind: "ref", ref: "policies", input: true },
      { name: "summary", kind: "longtext", input: true },
      { name: "cause", kind: "enum", options: CAUSES, input: true },
      { name: "incidentDate", kind: "date", input: true },
      { name: "fileBy", kind: "date", optional: true, input: true },
      { name: "status", kind: "enum", options: CLAIM_STATUSES, input: false },
      { name: "claimantId", kind: "text", input: false },
      { name: "itemCount", kind: "integer", input: false },
      { name: "claimedTotal", kind: "number", input: false },
      { name: "assessmentCount", kind: "integer", input: false },
    ],
    display: "summary",
    filters: ["status", "cause", "policyId"],
    paginated: true,
    canEdit: true,
    canDelete: true,
    createSchema: claimCreateSchema,
    updateSchema: claimUpdateSchema,
    actions: ["submit", "withdraw", "review", "approve", "deny", "appeal", "pay", "lapse"],
    children: [
      { path: "claim-items", parentField: "claimId" },
      { path: "assessments", parentField: "claimId" },
    ],
  },
  "claim-items": {
    path: "claim-items",
    singular: "claim item",
    title: "Claim items",
    blurb: "What was lost or damaged, item by item.",
    fields: [
      { name: "claimId", kind: "ref", ref: "claims", input: true, fixed: true },
      { name: "description", kind: "longtext", input: true },
      { name: "quantity", kind: "integer", input: true },
      { name: "unitPrice", kind: "number", input: true },
      { name: "amount", kind: "number", input: false },
      { name: "addedBy", kind: "text", input: false },
    ],
    display: "description",
    filters: [],
    paginated: false,
    canEdit: true,
    canDelete: true,
    createSchema: claimItemCreateSchema,
    updateSchema: claimItemUpdateSchema,
    actions: [],
    children: [],
  },
  assessments: {
    path: "assessments",
    singular: "assessment",
    title: "Assessments",
    blurb: "Adjusters' recommendations, written while a claim is under review.",
    fields: [
      { name: "claimId", kind: "ref", ref: "claims", input: true },
      { name: "recommendation", kind: "enum", options: RECOMMENDATIONS, input: true },
      { name: "amount", kind: "number", input: true },
      { name: "note", kind: "text", optional: true, input: true },
      { name: "adjusterId", kind: "text", input: false },
    ],
    display: "recommendation",
    filters: ["recommendation"],
    paginated: false,
    canEdit: false,
    canDelete: true,
    createSchema: assessmentCreateSchema,
    actions: [],
    children: [],
  },
};

export const RESOURCE_ORDER: ResourcePath[] = ["policies", "claims", "claim-items", "assessments"];

export function isResourcePath(s: string): s is ResourcePath {
  return (RESOURCE_ORDER as string[]).includes(s);
}

function words(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function fieldLabel(field: FieldDef): string {
  if (field.kind === "ref" && field.ref) return words(RESOURCES[field.ref].singular);
  return words(field.name);
}

export function actionLabel(action: string): string {
  return words(action);
}

export function fieldOf(def: ResourceDef, name: string): FieldDef {
  const f = def.fields.find((x) => x.name === name);
  if (!f) throw new Error(`Unknown field ${name}`);
  return f;
}

/** Table columns: the display field first (it carries the link), then the rest in order. */
export function columnsOf(def: ResourceDef, without?: string): FieldDef[] {
  const first = fieldOf(def, def.display);
  return [first, ...def.fields.filter((f) => f !== first)].filter((f) => f.name !== without);
}

export type Row = Record<string, unknown> & { id: string };

export function displayOf(def: ResourceDef, row: Row | undefined): string {
  if (!row) return "";
  const v = row[def.display];
  return typeof v === "string" && v ? v : row.id;
}
