import { useQueries } from "@tanstack/react-query";
import type { ZodType } from "zod";
import { organisationInput } from "../../shared/organisation.ts";
import { proposalInput } from "../../shared/proposal.ts";
import { reviewInput } from "../../shared/review.ts";
import { reviewerInput } from "../../shared/reviewer.ts";
import { api } from "./api.ts";

export type Row = Record<string, unknown>;
export type FieldKind = "text" | "longtext" | "number" | "ref";

export interface FieldDef {
  name: string;
  kind: FieldKind;
  required?: boolean;
  ref?: string;
  readOnly?: boolean;
  fixedOnEdit?: boolean;
  markdown?: boolean;
}

export interface FilterDef {
  key: string;
  label: string;
  param: string;
}

export interface ResourceDef {
  path: string;
  singular: string;
  plural: string;
  display: string | null;
  fields: FieldDef[];
  createSchema: ZodType;
  editSchema: ZodType;
  paged: boolean;
  search: boolean;
  filters: FilterDef[];
  actions: string[];
  children: { path: string; refField: string }[];
}

export const PAGE_SIZE = 10;

export const RESOURCES: Record<string, ResourceDef> = {
  organisations: {
    path: "organisations",
    singular: "Organisation",
    plural: "Organisations",
    display: "name",
    fields: [
      { name: "name", kind: "text", required: true },
      { name: "website", kind: "text" },
      { name: "proposalCount", kind: "number", readOnly: true },
    ],
    createSchema: organisationInput,
    editSchema: organisationInput.partial(),
    paged: false,
    search: false,
    filters: [],
    actions: [],
    children: [],
  },
  reviewers: {
    path: "reviewers",
    singular: "Reviewer",
    plural: "Reviewers",
    display: "userName",
    fields: [
      { name: "userName", kind: "text", required: true },
      { name: "fullName", kind: "text", required: true },
      { name: "organisationId", kind: "ref", ref: "organisations", required: true },
    ],
    createSchema: reviewerInput,
    editSchema: reviewerInput.partial(),
    paged: false,
    search: false,
    filters: [],
    actions: [],
    children: [],
  },
  proposals: {
    path: "proposals",
    singular: "Proposal",
    plural: "Applications",
    display: "title",
    fields: [
      { name: "title", kind: "text", required: true },
      { name: "organisationId", kind: "ref", ref: "organisations", required: true },
      { name: "amountRequested", kind: "number", required: true },
      { name: "status", kind: "text", readOnly: true },
      { name: "applicantId", kind: "text", readOnly: true },
      { name: "reviewCount", kind: "number", readOnly: true },
      { name: "averageScore", kind: "number", readOnly: true },
      { name: "summary", kind: "longtext", required: true, markdown: true },
    ],
    createSchema: proposalInput,
    editSchema: proposalInput.partial(),
    paged: true,
    search: true,
    filters: [
      { key: "status", label: "Status", param: "status" },
      { key: "organisationId", label: "Organisation", param: "organisationId" },
      { key: "amountRequested-min", label: "Amount requested from", param: "amountRequested.gte" },
      { key: "amountRequested-max", label: "Amount requested to", param: "amountRequested.lte" },
      { key: "averageScore-min", label: "Average score from", param: "averageScore.gte" },
    ],
    actions: ["submit", "review", "fund", "decline", "withdraw"],
    children: [{ path: "reviews", refField: "proposalId" }],
  },
  reviews: {
    path: "reviews",
    singular: "Review",
    plural: "Reviews",
    display: null,
    fields: [
      { name: "proposalId", kind: "ref", ref: "proposals", required: true, fixedOnEdit: true },
      { name: "score", kind: "number", required: true },
      { name: "comments", kind: "text" },
      { name: "reviewerId", kind: "text", readOnly: true },
    ],
    createSchema: reviewInput,
    editSchema: reviewInput.partial(),
    paged: false,
    search: false,
    filters: [],
    actions: [],
    children: [],
  },
};

export const APPLICATION_STATES = ["draft", "submitted", "in-review", "funded", "declined", "withdrawn"];

// Field label: the name split into words, capitalised; a reference takes the referred resource's singular name.
export function fieldLabel(field: FieldDef): string {
  if (field.ref) return RESOURCES[field.ref].singular;
  const spaced = field.name.replace(/-/g, " ").replace(/(?!^)([A-Z])/g, " $1").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function columnsOf(def: ResourceDef): FieldDef[] {
  return def.fields.filter((f) => f.kind !== "longtext");
}

export function refPaths(def: ResourceDef): string[] {
  return Array.from(new Set(def.fields.flatMap((f) => (f.ref ? [f.ref] : []))));
}

export function displayOf(def: ResourceDef, row: Row): string {
  if (def.display) return String(row[def.display] ?? row.id);
  return String(row.id);
}

export function formatValue(field: FieldDef, row: Row, lookups: Record<string, Record<string, string>>): string {
  const value = row[field.name];
  if (value === null || value === undefined || value === "") return "";
  if (field.kind === "ref") return lookups[field.ref ?? ""]?.[String(value)] ?? String(value);
  return String(value);
}

export async function fetchList(def: ResourceDef, qs: string): Promise<{ rows: Row[]; total: number }> {
  const data = await api<Row[] | { items: Row[]; total: number }>("GET", `/${def.path}${qs ? `?${qs}` : ""}`);
  if (Array.isArray(data)) return { rows: data, total: data.length };
  return { rows: data.items, total: data.total };
}

export async function fetchAll(path: string): Promise<Row[]> {
  const def = RESOURCES[path];
  return (await fetchList(def, def.paged ? "limit=1000" : "")).rows;
}

// Display names of the rows a page's reference fields point at.
export function useLookups(paths: string[]) {
  const results = useQueries({
    queries: paths.map((path) => ({ queryKey: ["all", path], queryFn: () => fetchAll(path) })),
  });
  const lookups: Record<string, Record<string, string>> = {};
  paths.forEach((path, i) => {
    const map: Record<string, string> = {};
    for (const row of results[i].data ?? []) map[String(row.id)] = displayOf(RESOURCES[path], row);
    lookups[path] = map;
  });
  return { lookups, loading: results.some((r) => r.isPending) };
}

export function buildQuery(def: ResourceDef, params: URLSearchParams, page: number): string {
  const sp = new URLSearchParams();
  if (def.search) {
    const q = params.get("q");
    if (q) sp.set("q", q);
  }
  for (const f of def.filters) {
    const value = params.get(f.param);
    if (value) sp.set(f.param, value);
  }
  if (def.paged) {
    sp.set("limit", String(PAGE_SIZE));
    sp.set("offset", String((page - 1) * PAGE_SIZE));
  }
  return sp.toString();
}

export function valuesFromUrl(def: ResourceDef, params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = { q: params.get("q") ?? "" };
  for (const f of def.filters) out[f.key] = params.get(f.param) ?? "";
  return out;
}

export function valuesFromRow(def: ResourceDef, row: Row): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of def.fields) {
    const value = row[f.name];
    out[f.name] = value === null || value === undefined ? "" : String(value);
  }
  return out;
}

// Turns the form's text into a request body. Empty optional values become null; numbers are parsed.
export function buildBody(
  def: ResourceDef,
  values: Record<string, string>,
  isEdit: boolean,
): { body: Row; errors: Record<string, string> } {
  const body: Row = {};
  const errors: Record<string, string> = {};
  for (const f of def.fields) {
    if (f.readOnly || (isEdit && f.fixedOnEdit)) continue;
    const raw = values[f.name] ?? "";
    const trimmed = raw.trim();
    if (trimmed === "") {
      if (f.required) errors[f.name] = "This field is required";
      else body[f.name] = null;
      continue;
    }
    if (f.kind === "number") {
      if (/^-?\d+(\.\d+)?$/.test(trimmed)) body[f.name] = Number(trimmed);
      else errors[f.name] = "Must be a number";
      continue;
    }
    body[f.name] = raw;
  }
  return { body, errors };
}
