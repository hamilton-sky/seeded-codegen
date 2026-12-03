import type { ZodType } from 'zod';
import { recommendations } from '../shared/assessment.ts';
import { ClaimInput, ClaimPatch, causes, claimMoves } from '../shared/claim.ts';
import { ClaimItemInput, ClaimItemPatch } from '../shared/claim-item.ts';
import { PolicyInput, PolicyPatch, products } from '../shared/policy.ts';
import { AssessmentInput } from '../shared/assessment.ts';

export type Row = { id: string } & Record<string, unknown>;
export type ListPayload = Row[] | { items: Row[]; total: number };

export const PAGE_SIZE = 10;

export type FieldKind = 'text' | 'long' | 'date' | 'number' | 'enum' | 'ref' | 'computed';

export type Field = {
  name: string;
  kind: FieldKind;
  label: string;
  required?: boolean;
  options?: readonly string[];
  ref?: string;
  integer?: boolean;
  min?: number;
  /** Shown but never changed once created. */
  fixed?: boolean;
  /** Offered as a filter on the list page (a text input that matches exactly). */
  filter?: boolean;
};

export type Resource = {
  path: string;
  singular: string;
  /** The field that names a row; null when the row is named by its id. */
  displayField: string | null;
  paginated: boolean;
  canEdit: boolean;
  canDelete: boolean;
  fields: Field[];
  actions: readonly string[];
  children: { path: string; parentField: string }[];
  create: ZodType;
  update: ZodType | null;
};

const policyNumber: Field = { name: 'number', kind: 'text', label: 'Number', required: true };

export const resources: Resource[] = [
  {
    path: 'policies',
    singular: 'policy',
    displayField: 'number',
    paginated: false,
    canEdit: true,
    canDelete: true,
    actions: [],
    children: [{ path: 'claims', parentField: 'policyId' }],
    create: PolicyInput,
    update: PolicyPatch,
    fields: [
      policyNumber,
      { name: 'holder', kind: 'text', label: 'Holder', required: true },
      { name: 'product', kind: 'enum', label: 'Product', options: products, required: true, filter: true },
      { name: 'coverageLimit', kind: 'number', label: 'Coverage limit', required: true, min: 0 },
      { name: 'claimCount', kind: 'computed', label: 'Claim count' },
    ],
  },
  {
    path: 'claims',
    singular: 'claim',
    displayField: 'summary',
    paginated: true,
    canEdit: true,
    canDelete: true,
    actions: claimMoves,
    children: [
      { path: 'claim-items', parentField: 'claimId' },
      { path: 'assessments', parentField: 'claimId' },
    ],
    create: ClaimInput,
    update: ClaimPatch,
    fields: [
      { name: 'policyId', kind: 'ref', label: 'Policy', ref: 'policies', required: true, fixed: true, filter: true },
      { name: 'summary', kind: 'long', label: 'Summary', required: true },
      { name: 'cause', kind: 'enum', label: 'Cause', options: causes, required: true, filter: true },
      { name: 'incidentDate', kind: 'date', label: 'Incident date', required: true },
      { name: 'fileBy', kind: 'date', label: 'File by' },
      { name: 'status', kind: 'computed', label: 'Status', filter: true },
      { name: 'claimantId', kind: 'computed', label: 'Claimant id' },
      { name: 'itemCount', kind: 'computed', label: 'Item count' },
      { name: 'claimedTotal', kind: 'computed', label: 'Claimed total' },
      { name: 'assessmentCount', kind: 'computed', label: 'Assessment count' },
    ],
  },
  {
    path: 'claim-items',
    singular: 'claim item',
    displayField: 'description',
    paginated: false,
    canEdit: true,
    canDelete: true,
    actions: [],
    children: [],
    create: ClaimItemInput,
    update: ClaimItemPatch,
    fields: [
      { name: 'claimId', kind: 'ref', label: 'Claim', ref: 'claims', required: true, fixed: true },
      { name: 'description', kind: 'long', label: 'Description', required: true },
      { name: 'quantity', kind: 'number', label: 'Quantity', required: true, integer: true, min: 1 },
      { name: 'unitPrice', kind: 'number', label: 'Unit price', required: true, min: 0 },
      { name: 'amount', kind: 'computed', label: 'Amount' },
      { name: 'addedBy', kind: 'computed', label: 'Added by' },
    ],
  },
  {
    path: 'assessments',
    singular: 'assessment',
    displayField: null,
    paginated: false,
    canEdit: false,
    canDelete: true,
    actions: [],
    children: [],
    create: AssessmentInput,
    update: null,
    fields: [
      { name: 'claimId', kind: 'ref', label: 'Claim', ref: 'claims', required: true, fixed: true },
      {
        name: 'recommendation',
        kind: 'enum',
        label: 'Recommendation',
        options: recommendations,
        required: true,
        filter: true,
      },
      { name: 'amount', kind: 'number', label: 'Amount', required: true, min: 0 },
      { name: 'note', kind: 'text', label: 'Note' },
      { name: 'adjusterId', kind: 'computed', label: 'Adjuster id' },
    ],
  },
];

export function resourceByPath(path: string): Resource | undefined {
  return resources.find((r) => r.path === path);
}

/** "fullName" -> "Full name"; dashes become spaces. */
export function labelOf(name: string): string {
  const spaced = name.replace(/-/g, ' ').replace(/([^\s])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
}

export function displayOf(res: Resource, row: Row): string {
  return res.displayField ? formatValue(row[res.displayField]) : row.id;
}

/** The columns of a list: the naming field first, then every field that is not long text. */
export function listColumns(res: Resource, omit?: string): Field[] {
  const display = res.fields.find((f) => f.name === res.displayField);
  const rest = res.fields.filter((f) => f !== display && f.kind !== 'long' && f.name !== omit);
  return display && display.name !== omit ? [display, ...rest] : rest;
}

export function optionsPath(ref: string): string {
  return ref === 'claims' ? '/claims?limit=100' : `/${ref}`;
}

export function rowsOf(payload: ListPayload | undefined): Row[] {
  if (!payload) return [];
  return Array.isArray(payload) ? payload : payload.items;
}

export function stringsFrom(res: Resource, row: Row): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of res.fields) {
    const v = row[f.name];
    out[f.name] = v === null || v === undefined ? '' : String(v);
  }
  return out;
}
