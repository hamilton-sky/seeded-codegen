import type { ZodType } from "zod";
import { organisationCreate, organisationUpdate } from "../shared/organisations.ts";
import { reviewerCreate, reviewerUpdate } from "../shared/reviewers.ts";
import { PROPOSAL_STATUSES, proposalCreate, proposalUpdate } from "../shared/proposals.ts";
import { reviewCreate, reviewUpdate } from "../shared/reviews.ts";

export type ResourcePath = "organisations" | "reviewers" | "proposals" | "reviews";

export type FieldKind = "text" | "email" | "textarea" | "number" | "reference";
/** editable: a control on the form; fixed: a control on create, plain text on edit; none: the server sets it. */
export type FieldForm = "editable" | "fixed" | "none";

export interface FieldDef {
  name: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  form: FieldForm;
  ref?: ResourcePath;
}

export interface FilterDef {
  name: string;
  label: string;
  kind: "select" | "reference" | "range" | "min";
  /** The query parameters this filter sends: one, or two (gte, lte) for a range. */
  params: string[];
  options?: readonly string[];
  ref?: ResourcePath;
}

export interface ResourceDef {
  path: ResourcePath;
  title: string;
  singular: string;
  /** The field that names a row elsewhere; empty when the resource has none. */
  display: string;
  fields: FieldDef[];
  allowCreate: boolean;
  allowEdit: boolean;
  allowDelete: boolean;
  paginated: boolean;
  search: boolean;
  filters: FilterDef[];
  schemas: { create: ZodType<any, any>; update: ZodType<any, any> };
}

/** "fullName" -> "Full name"; "userName" -> "User name". */
export function labelOf(name: string): string {
  let spaced = "";
  for (let i = 0; i < name.length; i++) {
    const ch = name[i];
    if (i > 0 && ch >= "A" && ch <= "Z") spaced += " ";
    spaced += ch;
  }
  const lower = spaced.replace(/-/g, " ").toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function field(name: string, kind: FieldKind, extra: Partial<FieldDef> = {}): FieldDef {
  const base = kind === "reference" ? name.replace(/Id$/, "") : name;
  return { name, label: labelOf(base), kind, required: false, form: "editable", ...extra };
}

export const RESOURCES: Record<ResourcePath, ResourceDef> = {
  organisations: {
    path: "organisations",
    title: "Organisations",
    singular: "Organisation",
    display: "name",
    fields: [
      field("name", "text", { required: true }),
      field("website", "text"),
      field("proposalCount", "number", { form: "none" }),
    ],
    allowCreate: true,
    allowEdit: true,
    allowDelete: true,
    paginated: false,
    search: false,
    filters: [],
    schemas: { create: organisationCreate, update: organisationUpdate },
  },
  reviewers: {
    path: "reviewers",
    title: "Reviewers",
    singular: "Reviewer",
    display: "userName",
    fields: [
      field("userName", "text", { required: true }),
      field("fullName", "text", { required: true }),
      field("organisationId", "reference", { required: true, ref: "organisations" }),
    ],
    allowCreate: true,
    allowEdit: true,
    allowDelete: true,
    paginated: false,
    search: false,
    filters: [],
    schemas: { create: reviewerCreate, update: reviewerUpdate },
  },
  proposals: {
    path: "proposals",
    title: "Applications",
    singular: "Application",
    display: "title",
    fields: [
      field("organisationId", "reference", { required: true, ref: "organisations" }),
      field("title", "text", { required: true }),
      field("summary", "textarea", { required: true }),
      field("amountRequested", "number", { required: true }),
      field("status", "text", { form: "none" }),
      field("applicantId", "text", { form: "none" }),
      field("reviewCount", "number", { form: "none" }),
      field("averageScore", "number", { form: "none" }),
    ],
    allowCreate: true,
    allowEdit: true,
    allowDelete: true,
    paginated: true,
    search: true,
    filters: [
      { name: "status", label: "Status", kind: "select", params: ["status"], options: PROPOSAL_STATUSES },
      { name: "organisationId", label: "Organisation", kind: "reference", ref: "organisations", params: ["organisationId"] },
      { name: "amountRequested", label: "Amount requested", kind: "range", params: ["amountRequested.gte", "amountRequested.lte"] },
      { name: "averageScore", label: "Lowest average score", kind: "min", params: ["averageScore.gte"] },
    ],
    schemas: { create: proposalCreate, update: proposalUpdate },
  },
  reviews: {
    path: "reviews",
    title: "Scores",
    singular: "Score",
    display: "",
    fields: [
      field("proposalId", "reference", { required: true, form: "fixed", ref: "proposals" }),
      field("score", "number", { required: true }),
      field("comments", "text"),
      field("reviewerId", "text", { form: "none" }),
    ],
    allowCreate: true,
    allowEdit: true,
    allowDelete: true,
    paginated: false,
    search: false,
    filters: [],
    schemas: { create: reviewCreate, update: reviewUpdate },
  },
};

export const RESOURCE_LIST: ResourceDef[] = [
  RESOURCES.organisations,
  RESOURCES.reviewers,
  RESOURCES.proposals,
  RESOURCES.reviews,
];

export const PAGE_SIZE = 10;

/** The actions a proposal page offers, and the statuses they are offered in. */
export const PROPOSAL_ACTIONS: { move: string; label: string; from: string[] }[] = [
  { move: "submit", label: "Submit", from: ["draft"] },
  { move: "withdraw", label: "Withdraw", from: ["draft", "submitted"] },
  { move: "review", label: "Send for review", from: ["submitted"] },
  { move: "fund", label: "Fund", from: ["in-review"] },
  { move: "decline", label: "Decline", from: ["in-review"] },
];

/** The resources a page of this resource reads names from. */
export function refPaths(def: ResourceDef): ResourcePath[] {
  const fromFields = def.fields.flatMap((f) => (f.kind === "reference" && f.ref ? [f.ref] : []));
  const fromFilters = def.filters.flatMap((f) => (f.ref ? [f.ref] : []));
  return [...fromFields, ...fromFilters];
}
