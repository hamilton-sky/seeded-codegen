import type { ZodType } from "zod";
import { APPOINTMENT_STATUSES, appointmentInput } from "../shared/appointments.ts";
import { patientInput } from "../shared/patients.ts";
import { practitionerInput, SPECIALTIES } from "../shared/practitioners.ts";

export interface FieldDef {
  name: string;
  kind: "text" | "email" | "longtext" | "number" | "datetime" | "select" | "ref";
  options?: readonly string[];
  optional?: boolean;
}

export type FilterDef =
  | { kind: "ref"; field: string }
  | { kind: "enum"; field: string; options: readonly string[] }
  | { kind: "range"; field: string; minParam: string; maxParam: string };

export interface ActionDef {
  name: string;
  label: string;
}

export interface ResourceConfig {
  path: string;
  singular: string;
  title: string;
  /** Form fields; empty when the resource has no form. */
  fields: FieldDef[];
  /** List columns, in order. The first links to the detail page. */
  columns: string[];
  /** Detail fields after Id, in order. */
  detail: string[];
  /** Reference fields, each mapped to the path of the resource it points at. */
  refs: Record<string, string>;
  filters: FilterDef[];
  actions: ActionDef[];
  canDelete: boolean;
  schema: ZodType;
}

export const practitionersConfig: ResourceConfig = {
  path: "practitioners",
  singular: "practitioner",
  title: "Practitioners",
  fields: [
    { name: "fullName", kind: "text" },
    { name: "specialty", kind: "select", options: SPECIALTIES },
    { name: "phone", kind: "text" },
  ],
  columns: ["fullName", "specialty", "phone"],
  detail: ["fullName", "specialty", "phone"],
  refs: {},
  filters: [],
  actions: [],
  canDelete: true,
  schema: practitionerInput,
};

export const patientsConfig: ResourceConfig = {
  path: "patients",
  singular: "patient",
  title: "Patients",
  fields: [
    { name: "fullName", kind: "text" },
    { name: "phone", kind: "text" },
    { name: "email", kind: "email", optional: true },
    { name: "notes", kind: "longtext", optional: true },
  ],
  columns: ["fullName", "phone", "email"],
  detail: ["fullName", "phone", "email", "notes"],
  refs: {},
  filters: [],
  actions: [],
  canDelete: true,
  schema: patientInput,
};

export const appointmentsConfig: ResourceConfig = {
  path: "appointments",
  singular: "appointment",
  title: "Appointments",
  fields: [
    { name: "practitionerId", kind: "ref" },
    { name: "patientId", kind: "ref" },
    { name: "startsAt", kind: "datetime" },
    { name: "minutes", kind: "number" },
    { name: "reason", kind: "text", optional: true },
  ],
  columns: ["startsAt", "minutes", "endsAt", "practitionerId", "patientId", "reason", "status", "bookedBy"],
  detail: ["practitionerId", "patientId", "startsAt", "minutes", "endsAt", "reason", "status", "bookedBy"],
  refs: { practitionerId: "practitioners", patientId: "patients" },
  filters: [
    { kind: "ref", field: "practitionerId" },
    { kind: "ref", field: "patientId" },
    { kind: "enum", field: "status", options: APPOINTMENT_STATUSES },
    { kind: "range", field: "startsAt", minParam: "startsAt.gte", maxParam: "startsAt.lt" },
  ],
  actions: [
    { name: "arrive", label: "Arrive" },
    { name: "finish", label: "Finish" },
    { name: "cancel", label: "Cancel" },
    { name: "no-show", label: "No-show" },
  ],
  canDelete: false,
  schema: appointmentInput,
};
