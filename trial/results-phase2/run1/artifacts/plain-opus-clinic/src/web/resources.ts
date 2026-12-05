import type { z } from "zod";
import { appointmentCreate, appointmentUpdate, MOVES } from "../shared/appointments.ts";
import { patientCreate, patientUpdate } from "../shared/patients.ts";
import { practitionerCreate, practitionerUpdate, SPECIALTIES } from "../shared/practitioners.ts";
import type { Row } from "./api.ts";

export type ResPath = "practitioners" | "patients" | "appointments";
export type FieldKind = "text" | "email" | "textarea" | "enum" | "ref" | "int" | "datetime";

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  options?: readonly string[];
  ref?: ResPath;
  /** Shown as a control on the forms (false: set by the server). */
  input: boolean;
}

export interface ResourceSpec {
  path: ResPath;
  singular: string;
  plural: string;
  fields: FieldSpec[];
  createSchema: z.ZodType;
  updateSchema: z.ZodType;
  canDelete: boolean;
  actions: readonly string[];
  paged: boolean;
  display: (row: Row) => string;
}

/** `fullName` → `Full name`. */
export function labelOf(name: string): string {
  const s = name
    .replace(/-/g, " ")
    .replace(/(?!^)([A-Z])/g, " $1")
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function fieldLabel(f: FieldSpec): string {
  if (f.kind === "ref" && f.ref) return labelOf(SPECS[f.ref].singular);
  return labelOf(f.name);
}

export const SPECS: Record<ResPath, ResourceSpec> = {
  practitioners: {
    path: "practitioners",
    singular: "practitioner",
    plural: "Practitioners",
    fields: [
      { name: "fullName", kind: "text", input: true },
      { name: "specialty", kind: "enum", options: SPECIALTIES, input: true },
      { name: "phone", kind: "text", input: true },
    ],
    createSchema: practitionerCreate,
    updateSchema: practitionerUpdate,
    canDelete: true,
    actions: [],
    paged: false,
    display: (r) => String(r.fullName ?? r.id),
  },
  patients: {
    path: "patients",
    singular: "patient",
    plural: "Patients",
    fields: [
      { name: "fullName", kind: "text", input: true },
      { name: "phone", kind: "text", input: true },
      { name: "email", kind: "email", input: true },
      { name: "notes", kind: "textarea", input: true },
    ],
    createSchema: patientCreate,
    updateSchema: patientUpdate,
    canDelete: true,
    actions: [],
    paged: false,
    display: (r) => String(r.fullName ?? r.id),
  },
  appointments: {
    path: "appointments",
    singular: "appointment",
    plural: "Appointments",
    fields: [
      { name: "practitionerId", kind: "ref", ref: "practitioners", input: true },
      { name: "patientId", kind: "ref", ref: "patients", input: true },
      { name: "startsAt", kind: "datetime", input: true },
      { name: "minutes", kind: "int", input: true },
      { name: "endsAt", kind: "datetime", input: false },
      { name: "reason", kind: "text", input: true },
      { name: "status", kind: "text", input: false },
      { name: "bookedBy", kind: "text", input: false },
    ],
    createSchema: appointmentCreate,
    updateSchema: appointmentUpdate,
    canDelete: false,
    actions: MOVES,
    paged: true,
    display: (r) => String(r.startsAt ?? r.id),
  },
};

export const RESOURCE_ORDER: ResPath[] = ["practitioners", "patients", "appointments"];

const lisbonFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Lisbon",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** `2031-04-10T09:30:00Z` → `2031-04-10 10:30` in Lisbon time. */
export function lisbonTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p: Record<string, string> = {};
  for (const part of lisbonFormat.formatToParts(d)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
