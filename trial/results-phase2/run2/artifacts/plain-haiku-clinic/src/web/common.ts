import type { FieldDef, ResourceDef, Row } from "./resources.ts";

export const PAGE_SIZE = 20;
const LISBON = "Europe/Lisbon";

// "fullName" -> "Full name"; "dueDate" -> "Due date". A reference "practitionerId" -> "Practitioner".
export function labelOf(name: string): string {
  const spaced = name.replace(/-/g, " ").replace(/([A-Z])/g, " $1").toLowerCase().trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function fieldLabel(f: FieldDef): string {
  return f.kind === "ref" ? labelOf(f.name.replace(/Id$/, "")) : labelOf(f.name);
}

function lisbonParts(date: Date): Record<string, string> {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: LISBON,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const out: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) out[part.type] = part.value;
  return out;
}

// Times are shown in Lisbon time.
export function lisbonText(iso: string): string {
  const p = lisbonParts(new Date(iso));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} (Lisbon)`;
}

// The Lisbon wall-clock time with its offset, as the form takes it back: 2031-04-10T10:30:00+01:00.
export function lisbonInput(iso: string): string {
  const date = new Date(iso);
  const p = lisbonParts(date);
  const wall = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour),
    Number(p.minute),
    Number(p.second),
  );
  const offset = Math.round((wall - date.getTime()) / 60000);
  const abs = Math.abs(offset);
  const pad = (n: number) => String(n).padStart(2, "0");
  const sign = offset < 0 ? "-" : "+";
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export type NameOf = (path: "practitioners" | "patients", id: string) => string | undefined;

export function displayValue(f: FieldDef, row: Row, nameOf: NameOf): string {
  const v = row[f.name];
  if (v === null || v === undefined || v === "") return "";
  if (f.kind === "ref" && f.refPath) return nameOf(f.refPath, String(v)) ?? String(v);
  if (f.kind === "datetime") return lisbonText(String(v));
  return String(v);
}

export function initialValues(def: ResourceDef, row: Row): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of def.fields) {
    const v = row[f.name];
    if (v === null || v === undefined) out[f.name] = "";
    else out[f.name] = f.kind === "datetime" ? lisbonInput(String(v)) : String(v);
  }
  return out;
}

// The request body from the form. Empty optional fields are omitted on create and cleared (null) on edit.
export function buildBody(def: ResourceDef, values: Record<string, string>, mode: "create" | "edit") {
  const body: Record<string, unknown> = {};
  for (const f of def.fields) {
    if (f.form !== "both") continue;
    const raw = (values[f.name] ?? "").trim();
    if (raw === "") {
      if (f.required) body[f.name] = "";
      else if (mode === "edit") body[f.name] = null;
      continue;
    }
    body[f.name] = f.kind === "number" && /^-?\d+$/.test(raw) ? Number(raw) : raw;
  }
  return body;
}

export interface FilterSpec {
  draft: string;
  param: string;
  label: string;
  testid: string;
}

// Filter controls and the query parameters they send. A range is two inputs: `-min` (…gte) and `-max` (…lt).
export function filterSpecs(def: ResourceDef): FilterSpec[] {
  const out: FilterSpec[] = [];
  for (const f of def.fields) {
    if (!f.filter) continue;
    const label = fieldLabel(f);
    if (f.filter === "range") {
      out.push({
        draft: `${f.name}-min`,
        param: `${f.name}.gte`,
        label: `${label} from`,
        testid: `${def.path}-filter-${f.name}-min`,
      });
      out.push({
        draft: `${f.name}-max`,
        param: `${f.name}.lt`,
        label: `${label} to`,
        testid: `${def.path}-filter-${f.name}-max`,
      });
    } else {
      out.push({ draft: f.name, param: f.name, label, testid: `${def.path}-filter-${f.name}` });
    }
  }
  return out;
}

// The data-testid (and anything else) for an input element's attributes. Typed loosely on purpose:
// MUI's slot props take it as HTML attributes.
export function inputProps(testid: string, extra: Record<string, unknown> = {}): never {
  return { "data-testid": testid, ...extra } as never;
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong";
}
