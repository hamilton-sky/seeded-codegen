import type { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { organisationCreateSchema, organisationPatchSchema } from "../shared/organisation.ts";
import { proposalCreateSchema, proposalPatchSchema } from "../shared/proposal.ts";
import { reviewCreateSchema, reviewPatchSchema } from "../shared/review.ts";
import { reviewerCreateSchema, reviewerPatchSchema } from "../shared/reviewer.ts";
import { fetchList } from "./api.ts";
import type { Row } from "./api.ts";

export type ResourcePath = "organisations" | "reviewers" | "proposals" | "reviews";
export type FieldKind = "text" | "longtext" | "number" | "ref";

export interface FieldDef {
  name: string;
  label: string;
  kind: FieldKind;
  ref?: ResourcePath;
  form?: boolean;
  fixedOnEdit?: boolean;
  optional?: boolean;
  markdown?: boolean;
  status?: boolean;
}

export interface ResourceDef {
  path: ResourcePath;
  singular: string;
  plural: string;
  intro: string;
  fields: FieldDef[];
  displayField: string | null;
  createSchema: z.ZodType;
  patchSchema: z.ZodType;
  actions: { name: string; label: string }[];
  paginated: boolean;
}

export const resources: Record<ResourcePath, ResourceDef> = {
  proposals: {
    path: "proposals",
    singular: "application",
    plural: "Applications",
    intro: "Grant applications from community groups, from draft to decision.",
    fields: [
      { name: "organisationId", label: "Organisation", kind: "ref", ref: "organisations", form: true },
      { name: "title", label: "Title", kind: "text", form: true },
      { name: "summary", label: "Summary", kind: "longtext", form: true, markdown: true },
      { name: "amountRequested", label: "Amount requested", kind: "number", form: true },
      { name: "status", label: "Status", kind: "text", status: true },
      { name: "applicantId", label: "Applicant id", kind: "text" },
      { name: "reviewCount", label: "Review count", kind: "number" },
      { name: "averageScore", label: "Average score", kind: "number" },
    ],
    displayField: "title",
    createSchema: proposalCreateSchema,
    patchSchema: proposalPatchSchema,
    actions: [
      { name: "submit", label: "Submit" },
      { name: "review", label: "Review" },
      { name: "fund", label: "Fund" },
      { name: "decline", label: "Decline" },
      { name: "withdraw", label: "Withdraw" },
    ],
    paginated: true,
  },
  organisations: {
    path: "organisations",
    singular: "organisation",
    plural: "Organisations",
    intro: "The community groups that apply for grants.",
    fields: [
      { name: "name", label: "Name", kind: "text", form: true },
      { name: "website", label: "Website", kind: "text", form: true, optional: true },
      { name: "proposalCount", label: "Proposal count", kind: "number" },
    ],
    displayField: "name",
    createSchema: organisationCreateSchema,
    patchSchema: organisationPatchSchema,
    actions: [],
    paginated: false,
  },
  reviewers: {
    path: "reviewers",
    singular: "reviewer",
    plural: "Reviewers",
    intro: "The chair's list of outside reviewers from the sector.",
    fields: [
      { name: "userName", label: "User name", kind: "text", form: true },
      { name: "fullName", label: "Full name", kind: "text", form: true },
      { name: "organisationId", label: "Organisation", kind: "ref", ref: "organisations", form: true },
    ],
    displayField: "userName",
    createSchema: reviewerCreateSchema,
    patchSchema: reviewerPatchSchema,
    actions: [],
    paginated: false,
  },
  reviews: {
    path: "reviews",
    singular: "review",
    plural: "Reviews",
    intro: "Scores from 1 to 10 given by reviewers to applications under review.",
    fields: [
      { name: "proposalId", label: "Proposal", kind: "ref", ref: "proposals", form: true, fixedOnEdit: true },
      { name: "score", label: "Score", kind: "number", form: true },
      { name: "comments", label: "Comments", kind: "text", form: true, optional: true },
      { name: "reviewerId", label: "Reviewer id", kind: "text" },
    ],
    displayField: null,
    createSchema: reviewCreateSchema,
    patchSchema: reviewPatchSchema,
    actions: [],
    paginated: false,
  },
};

export const navOrder: ResourcePath[] = ["proposals", "organisations", "reviewers", "reviews"];

export function isResourcePath(s: string): s is ResourcePath {
  return s === "organisations" || s === "reviewers" || s === "proposals" || s === "reviews";
}

export function displayValue(def: ResourceDef, row: Row): string {
  if (def.displayField) {
    const v = row[def.displayField];
    if (typeof v === "string" && v) return v;
  }
  return row.id;
}

/** Id → display value for every row of a referenced resource. */
export function useRefOptions(path: ResourcePath | undefined) {
  return useQuery({
    queryKey: [path ?? "none", "options"],
    queryFn: async () => {
      if (!path) return [] as { id: string; label: string }[];
      const params = path === "proposals" ? new URLSearchParams({ limit: "1000" }) : undefined;
      const list = await fetchList(path, params);
      return list.items.map((row) => ({ id: row.id, label: displayValue(resources[path], row) }));
    },
    enabled: !!path,
  });
}

export function formatValue(field: FieldDef, value: unknown, refLabels?: Map<string, string>): string {
  if (value === null || value === undefined) return "";
  if (field.kind === "ref" && typeof value === "string") return refLabels?.get(value) ?? value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  return String(value);
}
