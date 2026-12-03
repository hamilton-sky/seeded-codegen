import type { Row } from "./api";

export type ResourcePath = "courses" | "students" | "enrolments";

export type FieldKind = "text" | "email" | "int" | "choice" | "ref";

export type FieldDef = {
  name: string;
  kind: FieldKind;
  /** Shown on the forms (the server sets the others). */
  input: boolean;
  min?: number;
  max?: number;
  choices?: readonly string[];
  ref?: ResourcePath;
};

export type ActionDef = { name: string; label: string };

export type ResourceDef = {
  path: ResourcePath;
  title: string;
  singular: string;
  /** The field that names a row, or null when it is named by its id. */
  display: string | null;
  fields: FieldDef[];
  filters: string[];
  paginated: boolean;
  editable: boolean;
  actions: ActionDef[];
  /** Child sign-ups listed on the detail page, through `/<path>/<id>/enrolments`. */
  childRef?: "courseId" | "studentId";
};

export const DEPARTMENTS = ["math", "physics", "history", "art"] as const;

export const resources: Record<ResourcePath, ResourceDef> = {
  courses: {
    path: "courses",
    title: "Courses",
    singular: "course",
    display: "code",
    fields: [
      { name: "code", kind: "text", input: true },
      { name: "title", kind: "text", input: true },
      { name: "department", kind: "choice", input: true, choices: DEPARTMENTS },
      { name: "level", kind: "int", input: true, min: 100, max: 499 },
      { name: "credits", kind: "int", input: true, min: 1, max: 6 },
      { name: "capacity", kind: "int", input: true, min: 0, max: 100000 },
      { name: "status", kind: "text", input: false },
      { name: "enrolledCount", kind: "int", input: false },
      { name: "waitlistCount", kind: "int", input: false },
    ],
    filters: ["department", "status", "level"],
    paginated: true,
    editable: true,
    actions: [
      { name: "close", label: "Close" },
      { name: "reopen", label: "Reopen" },
      { name: "archive", label: "Archive" },
    ],
    childRef: "courseId",
  },
  students: {
    path: "students",
    title: "Students",
    singular: "student",
    display: "fullName",
    fields: [
      { name: "fullName", kind: "text", input: true },
      { name: "email", kind: "email", input: true },
      { name: "year", kind: "int", input: true, min: 1, max: 4 },
      { name: "enrolledCount", kind: "int", input: false },
      { name: "waitlistCount", kind: "int", input: false },
    ],
    filters: ["year"],
    paginated: false,
    editable: true,
    actions: [],
    childRef: "studentId",
  },
  enrolments: {
    path: "enrolments",
    title: "Enrolments",
    singular: "enrolment",
    display: null,
    fields: [
      { name: "courseId", kind: "ref", input: true, ref: "courses" },
      { name: "studentId", kind: "ref", input: true, ref: "students" },
      { name: "status", kind: "text", input: false },
    ],
    filters: ["status", "courseId", "studentId"],
    paginated: false,
    editable: false,
    actions: [{ name: "drop", label: "Drop" }],
  },
};

export const PAGE_SIZE = 10;

/** `fullName` → `Full name`; a reference is labelled with the resource it refers to. */
export function labelOf(name: string): string {
  const field = Object.values(resources)
    .flatMap((r) => r.fields)
    .find((f) => f.name === name && f.kind === "ref");
  if (field?.ref) return capitalise(resources[field.ref].singular);
  return capitalise(
    name
      .replace(/-/g, " ")
      .replace(/(?!^)([A-Z])/g, " $1")
      .toLowerCase(),
  );
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function displayOf(def: ResourceDef, row: Row): string {
  if (def.display === null) return row.id;
  const value = row[def.display];
  return typeof value === "string" ? value : row.id;
}

export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}
