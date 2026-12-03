import type { z } from "zod";
import { openingCreateSchema, departments, openingMoves } from "../shared/openings.ts";
import { candidateCreateSchema, sources } from "../shared/candidates.ts";
import {
  applicationCreateSchema,
  applicationMoves,
  applicationUpdateSchema,
  stages,
} from "../shared/applications.ts";
import { interviewCreateSchema, interviewUpdateSchema } from "../shared/interviews.ts";

export type ResourcePath = "openings" | "candidates" | "applications" | "interviews";

export type FieldKind = "text" | "email" | "longtext" | "int" | "bool" | "ref" | "date";

export type FieldDef = {
  name: string;
  kind: FieldKind;
  ref?: ResourcePath;
  /** Suggested values for a text field with a fixed set of choices. */
  choices?: readonly string[];
  required?: boolean;
  /** Shown on forms (false for values the server sets). */
  form: boolean;
  /** Can't change once created: plain text on the edit form. */
  fixed?: boolean;
  /** Label override, for fields that are not references to a resource. */
  label?: string;
};

export type ChildDef = { path: ResourcePath; via: string };

export type ResourceDef = {
  path: ResourcePath;
  singular: string;
  plural: string;
  fields: FieldDef[];
  createSchema: z.ZodType;
  editSchema: z.ZodType;
  filters: string[];
  paginated: boolean;
  actions: readonly string[];
  children: ChildDef[];
  /** The field naming a row elsewhere, or null to name it by id. */
  displayField: string | null;
  /** Fields whose choices are offered in filter inputs. */
};

export const resources: Record<ResourcePath, ResourceDef> = {
  openings: {
    path: "openings",
    singular: "opening",
    plural: "Roles",
    fields: [
      { name: "title", kind: "text", required: true, form: true },
      { name: "department", kind: "text", choices: departments, required: true, form: true },
      { name: "location", kind: "text", required: true, form: true },
      { name: "headcount", kind: "int", required: true, form: true },
      { name: "closesOn", kind: "date", form: true },
      { name: "status", kind: "text", form: false },
      { name: "applicationCount", kind: "int", form: false },
      { name: "hiredCount", kind: "int", form: false },
    ],
    createSchema: openingCreateSchema,
    editSchema: openingCreateSchema,
    filters: ["department", "status", "location"],
    paginated: false,
    actions: openingMoves,
    children: [{ path: "applications", via: "openingId" }],
    displayField: "title",
  },
  candidates: {
    path: "candidates",
    singular: "candidate",
    plural: "Candidates",
    fields: [
      { name: "fullName", kind: "text", required: true, form: true },
      { name: "email", kind: "email", required: true, form: true },
      { name: "source", kind: "text", choices: sources, required: true, form: true },
      { name: "phone", kind: "text", form: true },
      { name: "applicationCount", kind: "int", form: false },
    ],
    createSchema: candidateCreateSchema,
    editSchema: candidateCreateSchema,
    filters: ["source"],
    paginated: false,
    actions: [],
    children: [{ path: "applications", via: "candidateId" }],
    displayField: "fullName",
  },
  applications: {
    path: "applications",
    singular: "application",
    plural: "Applications",
    fields: [
      { name: "openingId", kind: "ref", ref: "openings", required: true, form: true, fixed: true },
      { name: "candidateId", kind: "ref", ref: "candidates", required: true, form: true, fixed: true },
      { name: "coverNote", kind: "text", form: true },
      { name: "stage", kind: "text", choices: stages, form: false },
      { name: "interviewCount", kind: "int", form: false },
      { name: "passCount", kind: "int", form: false },
      { name: "averageScore", kind: "int", form: false },
    ],
    createSchema: applicationCreateSchema,
    editSchema: applicationUpdateSchema,
    filters: ["stage", "openingId", "candidateId"],
    paginated: true,
    actions: applicationMoves,
    children: [{ path: "interviews", via: "applicationId" }],
    displayField: null,
  },
  interviews: {
    path: "interviews",
    singular: "interview",
    plural: "Interviews",
    fields: [
      { name: "applicationId", kind: "ref", ref: "applications", required: true, form: true, fixed: true },
      { name: "score", kind: "int", required: true, form: true },
      { name: "passed", kind: "bool", form: true },
      { name: "notes", kind: "longtext", form: true },
      { name: "interviewerId", kind: "text", form: false, label: "Interviewer id" },
    ],
    createSchema: interviewCreateSchema,
    editSchema: interviewUpdateSchema,
    filters: ["passed"],
    paginated: false,
    actions: [],
    children: [],
    displayField: null,
  },
};

export const resourceOrder: ResourcePath[] = ["openings", "candidates", "applications", "interviews"];

/** `fullName` → `Full name`, `job-board` → `Job board`. */
export function words(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function fieldLabel(field: FieldDef): string {
  if (field.label) return field.label;
  if (field.ref) return words(resources[field.ref].singular);
  return words(field.name);
}

export function fieldByName(def: ResourceDef, name: string): FieldDef {
  return def.fields.find((f) => f.name === name)!;
}

export type Row = { id: string } & Record<string, unknown>;

export function displayValue(def: ResourceDef, row: Row): string {
  if (!def.displayField) return row.id;
  const v = row[def.displayField];
  return typeof v === "string" && v ? v : row.id;
}
