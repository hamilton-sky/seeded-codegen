import type { ZodType } from "zod";
import { volunteerCreate } from "../shared/volunteer.ts";
import { shiftCreate } from "../shared/shift.ts";
import { signupCreate } from "../shared/signup.ts";

export type Row = Record<string, any>;
export type Lookups = { shifts: Row[]; volunteers: Row[] };
export type ResourcePath = "volunteers" | "shifts" | "signups";

export type FilterDef = {
  id: string; // the control's id is <path>-filter-<id>
  param: string; // the query parameter the API reads
  label: string;
  choices?: "shifts" | "volunteers" | { value: string; text: string }[];
};

export type ResourceDef = {
  path: ResourcePath;
  title: string;
  singular: string;
  columns: string[];
  form: string[];
  editable: boolean;
  deletable: boolean;
  filters: FilterDef[];
  schema: ZodType;
  actions: { name: string; label: string }[];
  child?: { param: string; columns: string[]; signUp?: boolean };
};

export const RESOURCES: Record<ResourcePath, ResourceDef> = {
  volunteers: {
    path: "volunteers",
    title: "Volunteers",
    singular: "volunteer",
    columns: ["fullName", "phone", "email", "userName", "shiftCount", "shifts"],
    form: ["fullName", "phone", "email", "userName"],
    editable: true,
    deletable: true,
    filters: [],
    schema: volunteerCreate,
    actions: [],
    child: { param: "volunteerId", columns: ["shiftId", "status", "signedUpBy"] },
  },
  shifts: {
    path: "shifts",
    title: "Shifts",
    singular: "shift",
    columns: ["title", "startsAt", "endsAt", "cap", "filled", "spotsLeft", "status"],
    form: ["title", "startsAt", "endsAt", "cap"],
    editable: true,
    deletable: true,
    filters: [
      {
        id: "status",
        param: "status",
        label: "Status",
        choices: [
          { value: "open", text: "Open" },
          { value: "cancelled", text: "Cancelled" },
        ],
      },
      { id: "startsAt-min", param: "startsAt.gte", label: "Starts at from" },
      { id: "startsAt-max", param: "startsAt.lt", label: "Starts at to" },
      { id: "spotsLeft", param: "spotsLeft.gte", label: "Spots left" },
    ],
    schema: shiftCreate,
    actions: [{ name: "cancel", label: "Cancel" }],
    child: { param: "shiftId", columns: ["volunteerId", "status", "signedUpBy"], signUp: true },
  },
  signups: {
    path: "signups",
    title: "Sign-ups",
    singular: "sign-up",
    columns: ["shiftId", "volunteerId", "status", "signedUpBy"],
    form: ["shiftId", "volunteerId"],
    editable: false,
    deletable: false,
    filters: [
      { id: "shiftId", param: "shiftId", label: "Shift", choices: "shifts" },
      { id: "volunteerId", param: "volunteerId", label: "Volunteer", choices: "volunteers" },
      {
        id: "status",
        param: "status",
        label: "Status",
        choices: [
          { value: "confirmed", text: "Confirmed" },
          { value: "cancelled", text: "Cancelled" },
        ],
      },
    ],
    schema: signupCreate,
    actions: [{ name: "cancel", label: "Cancel" }],
  },
};

export function fieldLabel(name: string): string {
  const base = name.endsWith("Id") ? name.slice(0, -2) : name;
  const words = base.replace(/([A-Z])/g, " $1").toLowerCase().trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function refTarget(name: string): "shifts" | "volunteers" | undefined {
  if (name === "shiftId") return "shifts";
  if (name === "volunteerId") return "volunteers";
  return undefined;
}

export function fieldKind(name: string): "email" | "number" | "ref" | "text" {
  if (name === "email") return "email";
  if (name === "cap") return "number";
  if (refTarget(name)) return "ref";
  return "text";
}

export function displayOf(target: "shifts" | "volunteers", row: Row): string {
  return target === "shifts" ? String(row.title) : String(row.fullName);
}

export function choicesOf(filter: FilterDef, lookups: Lookups): { value: string; text: string }[] | undefined {
  if (!filter.choices) return undefined;
  if (filter.choices === "shifts" || filter.choices === "volunteers") {
    return lookups[filter.choices].map((r) => ({ value: r.id, text: displayOf(filter.choices as "shifts" | "volunteers", r) }));
  }
  return filter.choices;
}

// Text shown in a table cell or on the detail page.
export function cellText(name: string, row: Row, lookups: Lookups): string {
  const value = row[name];
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map((v) => (typeof v === "object" ? String(v.title) : String(v))).join(", ");
  const target = refTarget(name);
  if (target) {
    const hit = lookups[target].find((r) => r.id === value);
    return hit ? displayOf(target, hit) : String(value);
  }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

export function valuesOf(def: ResourceDef, row: Row): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of def.form) out[name] = row[name] === null || row[name] === undefined ? "" : String(row[name]);
  return out;
}

// The request body: whole numbers are sent as numbers; everything else as typed.
export function buildPayload(def: ResourceDef, values: Record<string, string>): Row {
  const out: Row = {};
  for (const name of def.form) {
    const raw = values[name] ?? "";
    out[name] = fieldKind(name) === "number" && /^\s*-?\d+\s*$/.test(raw) ? Number(raw) : raw;
  }
  return out;
}
