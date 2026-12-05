import type { z } from "zod";
import { organisationCreate, organisationUpdate } from "../shared/organisations.ts";
import { proposalCreate, proposalUpdate } from "../shared/proposals.ts";
import { reviewerCreate, reviewerUpdate } from "../shared/reviewers.ts";
import { reviewCreate, reviewUpdate } from "../shared/reviews.ts";

export type FieldKind = "text" | "longtext" | "number" | "int";

export interface FieldDef {
  name: string;
  kind: FieldKind;
  /** The resource path this field refers to. */
  ref?: string;
  required?: boolean;
  /** Shown in the forms. */
  form?: boolean;
  /** Set once at creation, shown as plain text on the edit page. */
  fixed?: boolean;
  /** Rendered as Markdown on the detail page. */
  markdown?: boolean;
}

export interface ResourceDef {
  path: string;
  singular: string;
  title: string;
  intro: string;
  fields: FieldDef[];
  /** The field naming a row, or null to name it by id. */
  display: string | null;
  create: z.ZodType;
  update: z.ZodType;
  paginated?: boolean;
}

export const resources: ResourceDef[] = [
  {
    path: "organisations",
    singular: "organisation",
    title: "Organisations",
    intro: "Community groups that apply for grants, and the organisations reviewers belong to.",
    fields: [
      { name: "name", kind: "text", required: true, form: true },
      { name: "website", kind: "text", form: true },
      { name: "proposalCount", kind: "int" },
    ],
    display: "name",
    create: organisationCreate,
    update: organisationUpdate,
  },
  {
    path: "reviewers",
    singular: "reviewer",
    title: "Reviewers",
    intro: "The chair's list of outside reviewers who score applications.",
    fields: [
      { name: "userName", kind: "text", required: true, form: true },
      { name: "fullName", kind: "text", required: true, form: true },
      { name: "organisationId", kind: "text", ref: "organisations", required: true, form: true },
    ],
    display: "userName",
    create: reviewerCreate,
    update: reviewerUpdate,
  },
  {
    path: "proposals",
    singular: "proposal",
    title: "Applications",
    intro: "Grant applications, from draft through review to a decision.",
    fields: [
      { name: "organisationId", kind: "text", ref: "organisations", required: true, form: true },
      { name: "title", kind: "text", required: true, form: true },
      { name: "summary", kind: "longtext", required: true, form: true, markdown: true },
      { name: "amountRequested", kind: "number", required: true, form: true },
      { name: "status", kind: "text" },
      { name: "applicantId", kind: "text" },
      { name: "reviewCount", kind: "int" },
      { name: "averageScore", kind: "number" },
    ],
    display: "title",
    create: proposalCreate,
    update: proposalUpdate,
    paginated: true,
  },
  {
    path: "reviews",
    singular: "review",
    title: "Reviews",
    intro: "Reviewers' scores, from 1 to 10, with their comments.",
    fields: [
      { name: "proposalId", kind: "text", ref: "proposals", required: true, form: true, fixed: true },
      { name: "score", kind: "int", required: true, form: true },
      { name: "comments", kind: "text", form: true },
      { name: "reviewerId", kind: "text" },
    ],
    display: null,
    create: reviewCreate,
    update: reviewUpdate,
  },
];

export const resourceByPath = Object.fromEntries(resources.map((r) => [r.path, r])) as Record<string, ResourceDef>;

export function humanize(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function labelOf(field: FieldDef): string {
  if (field.ref) return humanize(resourceByPath[field.ref]?.singular ?? field.ref);
  return humanize(field.name);
}

export function displayOf(def: ResourceDef, row: Record<string, unknown>): string {
  const v = def.display ? row[def.display] : undefined;
  return v === undefined || v === null || v === "" ? String(row.id) : String(v);
}

export function formatValue(field: FieldDef, value: unknown, refNames?: Map<string, string>): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field.ref) return refNames?.get(String(value)) ?? String(value);
  return String(value);
}
