import type { ZodType } from "zod";
import { appointmentCreate, appointmentPatch } from "../shared/appointments.ts";
import { patientCreate, patientPatch } from "../shared/patients.ts";
import { practitionerCreate, practitionerPatch, specialties } from "../shared/practitioners.ts";
import { lisbonText } from "./common.ts";
import { createDraftStore, type DraftStore } from "./drafts.ts";

export type ResourcePath = "practitioners" | "patients" | "appointments";
export type FieldKind = "text" | "email" | "textarea" | "number" | "datetime" | "enum" | "ref";
export type Row = { id: string } & Record<string, string | number | boolean | null | undefined>;
export interface Page {
  items: Row[];
  total: number;
}

export interface FieldDef {
  name: string;
  kind: FieldKind;
  required?: boolean;
  options?: readonly string[];
  refPath?: "practitioners" | "patients";
  // "both": editable on the form. "readonly": shown read-only on the edit page only (server-set).
  form: "both" | "readonly";
  filter?: "text" | "range";
}

export interface ActionDef {
  name: string;
  label: string;
}

export interface ResourceDef {
  path: ResourcePath;
  singular: string;
  title: string;
  fields: FieldDef[];
  createSchema: ZodType;
  patchSchema: ZodType;
  canDelete: boolean;
  actions: ActionDef[];
  titleOf: (row: Row) => string;
  draft: DraftStore;
}

const practitioners: ResourceDef = {
  path: "practitioners",
  singular: "Practitioner",
  title: "Practitioners",
  fields: [
    { name: "fullName", kind: "text", required: true, form: "both" },
    { name: "specialty", kind: "enum", required: true, options: specialties, form: "both" },
    { name: "phone", kind: "text", required: true, form: "both" },
  ],
  createSchema: practitionerCreate,
  patchSchema: practitionerPatch,
  canDelete: true,
  actions: [],
  titleOf: (row) => String(row.fullName),
  draft: createDraftStore(),
};

const patients: ResourceDef = {
  path: "patients",
  singular: "Patient",
  title: "Patients",
  fields: [
    { name: "fullName", kind: "text", required: true, form: "both" },
    { name: "phone", kind: "text", required: true, form: "both" },
    { name: "email", kind: "email", form: "both" },
    { name: "notes", kind: "textarea", form: "both" },
  ],
  createSchema: patientCreate,
  patchSchema: patientPatch,
  canDelete: true,
  actions: [],
  titleOf: (row) => String(row.fullName),
  draft: createDraftStore(),
};

const appointments: ResourceDef = {
  path: "appointments",
  singular: "Appointment",
  title: "Appointments",
  fields: [
    { name: "practitionerId", kind: "ref", required: true, refPath: "practitioners", form: "both", filter: "text" },
    { name: "patientId", kind: "ref", required: true, refPath: "patients", form: "both", filter: "text" },
    { name: "startsAt", kind: "datetime", required: true, form: "both", filter: "range" },
    { name: "minutes", kind: "number", required: true, form: "both" },
    { name: "endsAt", kind: "datetime", form: "readonly" },
    { name: "reason", kind: "text", form: "both" },
    { name: "status", kind: "text", form: "readonly", filter: "text" },
    { name: "bookedBy", kind: "text", form: "readonly" },
  ],
  createSchema: appointmentCreate,
  patchSchema: appointmentPatch,
  canDelete: false,
  actions: [
    { name: "arrive", label: "Arrive" },
    { name: "finish", label: "Finish" },
    { name: "cancel", label: "Cancel" },
    { name: "no-show", label: "No-show" },
  ],
  titleOf: (row) => `Appointment ${lisbonText(String(row.startsAt))}`,
  draft: createDraftStore(),
};

export const RESOURCES: ResourceDef[] = [practitioners, patients, appointments];

export function resourceByPath(path: string): ResourceDef | undefined {
  return RESOURCES.find((r) => r.path === path);
}
