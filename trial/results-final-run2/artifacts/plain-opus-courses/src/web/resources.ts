export type ResourcePath = "courses" | "students" | "enrolments";

export type FieldKind = "text" | "email" | "int" | "enum" | "ref";

export interface FieldDef {
  name: string;
  kind: FieldKind;
  /** Set by the server: shown, never edited. */
  computed?: boolean;
  options?: readonly string[];
  ref?: ResourcePath;
  min?: number;
  max?: number;
}

export interface ActionDef {
  name: string;
  label: string;
}

export interface ResourceDef {
  path: ResourcePath;
  title: string;
  singular: string;
  fields: FieldDef[];
  /** The field that names a row elsewhere; null means the id. */
  display: string | null;
  filters: string[];
  paginated: boolean;
  editable: boolean;
  actions: ActionDef[];
}

export type Row = Record<string, unknown> & { id: string };

export const resources: Record<ResourcePath, ResourceDef> = {
  courses: {
    path: "courses",
    title: "Courses",
    singular: "Course",
    fields: [
      { name: "code", kind: "text" },
      { name: "title", kind: "text" },
      { name: "department", kind: "enum", options: ["math", "physics", "history", "art"] },
      { name: "level", kind: "int", min: 100, max: 499 },
      { name: "credits", kind: "int", min: 1, max: 6 },
      { name: "capacity", kind: "int", min: 1 },
      { name: "status", kind: "text", computed: true },
      { name: "enrolledCount", kind: "int", computed: true },
      { name: "waitlistCount", kind: "int", computed: true },
    ],
    display: "code",
    filters: ["department", "status", "level"],
    paginated: true,
    editable: true,
    actions: [
      { name: "close", label: "Close" },
      { name: "reopen", label: "Reopen" },
      { name: "archive", label: "Archive" },
    ],
  },
  students: {
    path: "students",
    title: "Students",
    singular: "Student",
    fields: [
      { name: "fullName", kind: "text" },
      { name: "email", kind: "email" },
      { name: "year", kind: "int", min: 1, max: 4 },
      { name: "enrolledCount", kind: "int", computed: true },
      { name: "waitlistCount", kind: "int", computed: true },
    ],
    display: "fullName",
    filters: ["year"],
    paginated: false,
    editable: true,
    actions: [],
  },
  enrolments: {
    path: "enrolments",
    title: "Sign-ups",
    singular: "Enrolment",
    fields: [
      { name: "courseId", kind: "ref", ref: "courses" },
      { name: "studentId", kind: "ref", ref: "students" },
      { name: "status", kind: "text", computed: true },
    ],
    display: null,
    filters: ["status", "courseId", "studentId"],
    paginated: false,
    editable: false,
    actions: [{ name: "drop", label: "Drop" }],
  },
};

export const PAGE_SIZE = 10;

/** `fullName` -> `Full name`; a reference takes its resource's singular name. */
export function labelFor(field: string): string {
  const def = Object.values(resources)
    .flatMap((r) => r.fields)
    .find((f) => f.name === field && f.kind === "ref");
  if (def?.ref) return humanize(resources[def.ref].singular);
  return humanize(field);
}

export function humanize(name: string): string {
  const spaced = name
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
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
