import type { ZodType } from "zod";
import { policyInput, policyPatch } from "../shared/policy.ts";
import { claimInput, claimPatch } from "../shared/claim.ts";
import { itemInput, itemPatch } from "../shared/claim-item.ts";
import { assessmentInput } from "../shared/assessment.ts";

export type Kind = "text" | "longtext" | "number" | "ref";

export type FieldDef = {
  name: string;
  kind: Kind;
  /** For a reference: the path of the resource it points at. */
  ref?: string;
  required?: boolean;
  /** "none" means the server sets it: shown, never typed. */
  input: "all" | "none";
  /** On the edit page the field is plain text: it cannot change once created. */
  fixed?: boolean;
};

export type ResourceDef = {
  path: string;
  singular: string;
  title: string;
  fields: FieldDef[];
  filters: string[];
  paginated: boolean;
  canEdit: boolean;
  canDelete: boolean;
  actions: { name: string; label: string }[];
  children: { path: string; refField: string; title: string }[];
  createSchema: ZodType;
  editSchema: ZodType | null;
};

function field(name: string, kind: Kind, extra: Partial<FieldDef> = {}): FieldDef {
  return { name, kind, input: "all", ...extra };
}

const moves = [
  { name: "submit", label: "Submit" },
  { name: "withdraw", label: "Withdraw" },
  { name: "review", label: "Start review" },
  { name: "approve", label: "Approve" },
  { name: "deny", label: "Deny" },
  { name: "appeal", label: "Appeal" },
  { name: "pay", label: "Pay" },
  { name: "lapse", label: "Lapse" },
];

export const resources: ResourceDef[] = [
  {
    path: "policies",
    singular: "policy",
    title: "Policies",
    fields: [
      field("number", "text", { required: true }),
      field("holder", "text", { required: true }),
      field("product", "text", { required: true }),
      field("coverageLimit", "number", { required: true }),
      field("claimCount", "number", { input: "none" }),
    ],
    filters: ["product"],
    paginated: false,
    canEdit: true,
    canDelete: true,
    actions: [],
    children: [{ path: "claims", refField: "policyId", title: "Claims on this policy" }],
    createSchema: policyInput,
    editSchema: policyPatch,
  },
  {
    path: "claims",
    singular: "claim",
    title: "Claims",
    fields: [
      field("summary", "longtext", { required: true }),
      field("cause", "text", { required: true }),
      field("incidentDate", "text", { required: true }),
      field("fileBy", "text"),
      field("policyId", "ref", { ref: "policies", required: true }),
      field("status", "text", { input: "none" }),
      field("claimantId", "text", { input: "none" }),
      field("itemCount", "number", { input: "none" }),
      field("claimedTotal", "number", { input: "none" }),
      field("assessmentCount", "number", { input: "none" }),
    ],
    filters: ["status", "cause", "policyId"],
    paginated: true,
    canEdit: true,
    canDelete: true,
    actions: moves,
    children: [
      { path: "claim-items", refField: "claimId", title: "Items" },
      { path: "assessments", refField: "claimId", title: "Assessments" },
    ],
    createSchema: claimInput,
    editSchema: claimPatch,
  },
  {
    path: "claim-items",
    singular: "claim item",
    title: "Claim items",
    fields: [
      field("description", "longtext", { required: true }),
      field("quantity", "number", { required: true }),
      field("unitPrice", "number", { required: true }),
      field("amount", "number", { input: "none" }),
      field("claimId", "ref", { ref: "claims", required: true, fixed: true }),
      field("addedBy", "text", { input: "none" }),
    ],
    filters: [],
    paginated: false,
    canEdit: true,
    canDelete: true,
    actions: [],
    children: [],
    createSchema: itemInput,
    editSchema: itemPatch,
  },
  {
    path: "assessments",
    singular: "assessment",
    title: "Assessments",
    fields: [
      field("recommendation", "text", { required: true }),
      field("amount", "number", { required: true }),
      field("note", "text"),
      field("claimId", "ref", { ref: "claims", required: true, fixed: true }),
      field("adjusterId", "text", { input: "none" }),
    ],
    filters: ["recommendation"],
    paginated: false,
    canEdit: false,
    canDelete: true,
    actions: [],
    children: [],
    createSchema: assessmentInput,
    editSchema: null,
  },
];

export function byPath(path: string): ResourceDef | undefined {
  return resources.find((r) => r.path === path);
}

/** "fullName" becomes "Full name"; a reference is labelled with the singular name of what it points at. */
export function sentence(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function labelOf(f: FieldDef): string {
  if (f.kind === "ref" && f.ref) {
    const target = byPath(f.ref);
    return sentence(target?.singular ?? f.ref);
  }
  return sentence(f.name);
}

/** The field whose text names a row: its first required text field that is not a reference. */
export function displayField(def: ResourceDef): string {
  const f = def.fields.find((x) => x.required && (x.kind === "text" || x.kind === "longtext"));
  return f ? f.name : "id";
}
