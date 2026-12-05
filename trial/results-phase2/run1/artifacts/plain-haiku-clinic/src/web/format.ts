import type { Option } from "./hooks.ts";

const LISBON = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Lisbon",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function lisbonParts(date: Date): Record<string, string> {
  return Object.fromEntries(LISBON.formatToParts(date).map((p) => [p.type, p.value]));
}

/** 2031-04-10 10:30 (Lisbon time) */
export function formatLisbon(iso: string): string {
  const p = lisbonParts(new Date(iso));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} (Lisbon time)`;
}

/** The same instant written in Lisbon time with its offset, ready for the form: 2031-04-10T10:30:00+01:00 */
export function toLisbonInput(iso: string): string {
  const date = new Date(iso);
  const p = lisbonParts(date);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  const offset = Math.round((asUtc - date.getTime()) / 60_000);
  const sign = offset >= 0 ? "+" : "-";
  const abs = Math.abs(offset);
  const hh = String(Math.floor(abs / 60)).padStart(2, "0");
  const mm = String(abs % 60).padStart(2, "0");
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${sign}${hh}:${mm}`;
}

/** A field's label from its JSON name: fullName -> Full name. */
export function fieldLabel(name: string): string {
  const spaced = name
    .replace(/-/g, " ")
    .replace(/([A-Z])/g, " $1")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** A reference's label is the referred resource's singular name: practitioners -> Practitioner. */
export function labelOf(refs: Record<string, string>, name: string): string {
  const ref = refs[name];
  if (ref) {
    const singular = ref.replace(/s$/, "");
    return singular.charAt(0).toUpperCase() + singular.slice(1);
  }
  return fieldLabel(name);
}

export function cellText(name: string, value: unknown, refOptions: Record<string, Option[]>): string {
  if (value === null || value === undefined || value === "") return "";
  if (name === "startsAt" || name === "endsAt") return formatLisbon(String(value));
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return String(value);
  const options = refOptions[name];
  if (options) return options.find((o) => o.id === value)?.label ?? String(value);
  return String(value);
}
