import Chip from "@mui/material/Chip";
import { createDraftStore, type FieldDef } from "../components/form.tsx";
import type { Resource } from "../components/crud.tsx";
import {
  practitionerCreateSchema,
  practitionerUpdateSchema,
  SPECIALTIES,
  type Practitioner,
} from "../../shared/practitioners.ts";
import { patientCreateSchema, patientUpdateSchema, type Patient } from "../../shared/patients.ts";

const practitionerFields: FieldDef[] = [
  { name: "fullName", label: "Full name", kind: "text", required: true, maxLength: 200 },
  {
    name: "specialty",
    label: "Specialty",
    kind: "select",
    required: true,
    options: SPECIALTIES.map((s) => ({ value: s, label: s })),
  },
  { name: "phone", label: "Phone", kind: "text", required: true, maxLength: 40 },
];

const specialtyColor = { physio: "secondary", dental: "primary", general: "default" } as const;

export const practitionersResource: Resource<Practitioner> = {
  path: "practitioners",
  singular: "Practitioner",
  plural: "Practitioners",
  title: (p) => p.fullName,
  useFields: () => practitionerFields,
  createSchema: practitionerCreateSchema,
  updateSchema: practitionerUpdateSchema,
  toValues: (p) => ({ fullName: p.fullName, specialty: p.specialty, phone: p.phone }),
  detail: (p) => [
    ["Full name", p.fullName],
    ["Specialty", p.specialty],
    ["Phone", p.phone],
  ],
  columns: [
    { label: "Full name", cell: (p) => p.fullName },
    {
      label: "Specialty",
      cell: (p) => <Chip size="small" variant="outlined" color={specialtyColor[p.specialty] ?? "default"} label={p.specialty} />,
    },
    { label: "Phone", cell: (p) => p.phone },
  ],
  canDelete: true,
  drafts: createDraftStore(),
  emptyText: "No practitioners yet.",
};

const patientFields: FieldDef[] = [
  { name: "fullName", label: "Full name", kind: "text", required: true, maxLength: 200 },
  { name: "phone", label: "Phone", kind: "text", required: true, maxLength: 40 },
  { name: "email", label: "Email", kind: "email" },
  {
    name: "notes",
    label: "Notes",
    kind: "textarea",
    maxLength: 2000,
    help: (v) => `${v.length} / 2000`,
  },
];

export const patientsResource: Resource<Patient> = {
  path: "patients",
  singular: "Patient",
  plural: "Patients",
  title: (p) => p.fullName,
  useFields: () => patientFields,
  createSchema: patientCreateSchema,
  updateSchema: patientUpdateSchema,
  toValues: (p) => ({ fullName: p.fullName, phone: p.phone, email: p.email ?? "", notes: p.notes ?? "" }),
  detail: (p) => [
    ["Full name", p.fullName],
    ["Phone", p.phone],
    ["Email", p.email ?? ""],
    ["Notes", p.notes ?? ""],
  ],
  columns: [
    { label: "Full name", cell: (p) => p.fullName },
    { label: "Phone", cell: (p) => p.phone },
    { label: "Email", cell: (p) => p.email ?? "" },
  ],
  canDelete: true,
  drafts: createDraftStore(),
  emptyText: "No patients yet.",
};
