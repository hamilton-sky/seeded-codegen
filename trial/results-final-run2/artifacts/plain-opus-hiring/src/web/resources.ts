import type { z } from "zod";
import { applicationActions, applicationCreateSchema, applicationUpdateSchema, stages } from "../shared/applications.ts";
import { candidateCreateSchema, candidateUpdateSchema, sources } from "../shared/candidates.ts";
import { interviewCreateSchema, interviewUpdateSchema } from "../shared/interviews.ts";
import { departments, openingActions, openingCreateSchema, openingStatuses, openingUpdateSchema } from "../shared/openings.ts";

export type FieldKind = "text" | "email" | "longtext" | "number" | "boolean" | "enum" | "ref";

export type FieldDef = {
  name: string;
  kind: FieldKind;
  options?: readonly string[];
  /** The resource path a reference points to. */
  ref?: string;
  /** Shown in the new/edit forms. */
  form?: boolean;
  /** Shown on the edit form as plain text: fixed once created. */
  fixed?: boolean;
  required?: boolean;
};

export type ChildDef = { path: string; parentField: string };

export type ResourceDef = {
  path: string;
  singular: string;
  title: string;
  fields: FieldDef[];
  filters: string[];
  paginated?: boolean;
  actions: readonly string[];
  children: ChildDef[];
  createSchema: z.ZodType;
  updateSchema: z.ZodType;
  /** The field that names a row elsewhere; the id when there is none. */
  displayField?: string;
};

export type Row = { id: string } & Record<string, unknown>;

export const resources: ResourceDef[] = [
  {
    path: "openings",
    singular: "Opening",
    title: "Roles",
    displayField: "title",
    fields: [
      { name: "title", kind: "text", form: true, required: true },
      { name: "department", kind: "enum", options: departments, form: true, required: true },
      { name: "location", kind: "text", form: true, required: true },
      { name: "headcount", kind: "number", form: true, required: true },
      { name: "closesOn", kind: "text", form: true },
      { name: "status", kind: "enum", options: openingStatuses },
      { name: "applicationCount", kind: "number" },
      { name: "hiredCount", kind: "number" },
    ],
    filters: ["department", "status", "location"],
    actions: openingActions,
    children: [{ path: "applications", parentField: "openingId" }],
    createSchema: openingCreateSchema,
    updateSchema: openingUpdateSchema,
  },
  {
    path: "candidates",
    singular: "Candidate",
    title: "Candidates",
    displayField: "fullName",
    fields: [
      { name: "fullName", kind: "text", form: true, required: true },
      { name: "email", kind: "email", form: true, required: true },
      { name: "source", kind: "enum", options: sources, form: true, required: true },
      { name: "phone", kind: "text", form: true },
      { name: "applicationCount", kind: "number" },
    ],
    filters: ["source"],
    actions: [],
    children: [{ path: "applications", parentField: "candidateId" }],
    createSchema: candidateCreateSchema,
    updateSchema: candidateUpdateSchema,
  },
  {
    path: "applications",
    singular: "Application",
    title: "Applications",
    fields: [
      { name: "openingId", kind: "ref", ref: "openings", form: true, fixed: true, required: true },
      { name: "candidateId", kind: "ref", ref: "candidates", form: true, fixed: true, required: true },
      { name: "coverNote", kind: "text", form: true },
      { name: "stage", kind: "enum", options: stages },
      { name: "interviewCount", kind: "number" },
      { name: "passCount", kind: "number" },
      { name: "averageScore", kind: "number" },
    ],
    filters: ["stage", "openingId", "candidateId"],
    paginated: true,
    actions: applicationActions,
    children: [{ path: "interviews", parentField: "applicationId" }],
    createSchema: applicationCreateSchema,
    updateSchema: applicationUpdateSchema,
  },
  {
    path: "interviews",
    singular: "Interview",
    title: "Interviews",
    fields: [
      { name: "applicationId", kind: "ref", ref: "applications", form: true, fixed: true, required: true },
      { name: "score", kind: "number", form: true, required: true },
      { name: "passed", kind: "boolean", form: true, required: true },
      { name: "notes", kind: "longtext", form: true },
      { name: "interviewerId", kind: "text" },
    ],
    filters: ["passed"],
    actions: [],
    children: [],
    createSchema: interviewCreateSchema,
    updateSchema: interviewUpdateSchema,
  },
];

export function resource(path: string): ResourceDef | undefined {
  return resources.find((r) => r.path === path);
}

/** `fullName` → `Full name`, `job-board` → `Job board`. */
export function humanize(name: string): string {
  const words = name
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function fieldLabel(field: FieldDef): string {
  if (field.kind === "ref" && field.ref) return humanize(resource(field.ref)?.singular ?? field.name);
  return humanize(field.name);
}

export function fieldByName(def: ResourceDef, name: string): FieldDef {
  const f = def.fields.find((x) => x.name === name);
  if (!f) throw new Error(`Unknown field ${name}`);
  return f;
}

export function displayValue(def: ResourceDef | undefined, row: Row | undefined, fallbackId: string): string {
  if (!def || !row) return fallbackId;
  if (!def.displayField) return row.id;
  const v = row[def.displayField];
  return typeof v === "string" && v ? v : row.id;
}

/** How a plain value looks in a cell or on a detail page. */
export function showValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  return String(value);
}

export function actionLabel(action: string): string {
  return humanize(action);
}
