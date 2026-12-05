import type { ZodType } from 'zod';
import { practitionerCreate, SPECIALTIES } from '../shared/practitioners.ts';
import { patientCreate } from '../shared/patients.ts';
import { appointmentCreate, MINUTE_CHOICES, STATUSES } from '../shared/appointments.ts';

export type Path = 'practitioners' | 'patients' | 'appointments';

export interface Option {
  value: string;
  text: string;
}

export interface Field {
  name: string;
  label: string;
  kind: 'text' | 'email' | 'textarea' | 'choice' | 'ref' | 'minutes' | 'datetime';
  options?: Option[];
  ref?: Path;
  optional?: boolean;
  writable?: boolean;
  help?: string;
}

export interface FilterDef {
  key: string;
  label: string;
  kind: 'ref' | 'choice' | 'range';
  ref?: Path;
  options?: Option[];
  min?: string;
  max?: string;
}

export interface Resource {
  path: Path;
  singular: string;
  title: string;
  nameField?: string;
  fields: Field[];
  columns: string[];
  filters: FilterDef[];
  actions: { name: string; label: string }[];
  canDelete: boolean;
  schema: ZodType;
}

const choices = (values: readonly string[]): Option[] => values.map((v) => ({ value: v, text: v }));

export const MINUTE_OPTIONS: Option[] = MINUTE_CHOICES.map((m) => ({ value: String(m), text: String(m) }));

const practitioners: Resource = {
  path: 'practitioners',
  singular: 'Practitioner',
  title: 'Practitioners',
  nameField: 'fullName',
  fields: [
    { name: 'fullName', label: 'Full name', kind: 'text' },
    { name: 'specialty', label: 'Specialty', kind: 'choice', options: choices(SPECIALTIES) },
    { name: 'phone', label: 'Phone', kind: 'text' },
  ],
  columns: ['fullName', 'specialty', 'phone'],
  filters: [],
  actions: [],
  canDelete: true,
  schema: practitionerCreate,
};

const patients: Resource = {
  path: 'patients',
  singular: 'Patient',
  title: 'Patients',
  nameField: 'fullName',
  fields: [
    { name: 'fullName', label: 'Full name', kind: 'text' },
    { name: 'phone', label: 'Phone', kind: 'text' },
    { name: 'email', label: 'Email', kind: 'email', optional: true },
    { name: 'notes', label: 'Notes', kind: 'textarea', optional: true },
  ],
  columns: ['fullName', 'phone', 'email'],
  filters: [],
  actions: [],
  canDelete: true,
  schema: patientCreate,
};

const appointments: Resource = {
  path: 'appointments',
  singular: 'Appointment',
  title: 'Appointments',
  fields: [
    { name: 'practitionerId', label: 'Practitioner', kind: 'ref', ref: 'practitioners' },
    { name: 'patientId', label: 'Patient', kind: 'ref', ref: 'patients' },
    {
      name: 'startsAt',
      label: 'Starts at',
      kind: 'datetime',
      help: 'Include the time zone, e.g. 2031-04-10T09:30:00+01:00 (Lisbon time).',
    },
    { name: 'minutes', label: 'Minutes', kind: 'minutes' },
    { name: 'reason', label: 'Reason', kind: 'text', optional: true },
    { name: 'endsAt', label: 'Ends at', kind: 'datetime', writable: false },
    { name: 'status', label: 'Status', kind: 'text', writable: false },
    { name: 'bookedBy', label: 'Booked by', kind: 'text', writable: false },
  ],
  columns: ['startsAt', 'endsAt', 'practitionerId', 'patientId', 'minutes', 'status', 'reason', 'bookedBy'],
  filters: [
    { key: 'practitionerId', label: 'Practitioner', kind: 'ref', ref: 'practitioners' },
    { key: 'patientId', label: 'Patient', kind: 'ref', ref: 'patients' },
    { key: 'status', label: 'Status', kind: 'choice', options: choices(STATUSES) },
    { key: 'startsAt', label: 'Starts at', kind: 'range', min: 'startsAt.gte', max: 'startsAt.lt' },
  ],
  actions: [
    { name: 'arrive', label: 'Arrive' },
    { name: 'finish', label: 'Finish' },
    { name: 'cancel', label: 'Cancel' },
    { name: 'no-show', label: 'No-show' },
  ],
  canDelete: false,
  schema: appointmentCreate,
};

export const RESOURCES: Record<Path, Resource> = { practitioners, patients, appointments };

export function refPaths(res: Resource): Path[] {
  const paths = new Set<Path>();
  for (const f of res.fields) if (f.kind === 'ref' && f.ref) paths.add(f.ref);
  for (const f of res.filters) if (f.kind === 'ref' && f.ref) paths.add(f.ref);
  return [...paths];
}
