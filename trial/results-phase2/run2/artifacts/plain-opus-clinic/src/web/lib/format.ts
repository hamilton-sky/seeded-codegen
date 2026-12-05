import { isZonedDateTime } from "../../shared/common.ts";

const lisbon = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Lisbon",
  weekday: "short",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** A time as Lisbon shows it, e.g. "Thu, 10 Apr 2031, 10:30". */
export function lisbonTime(value: string | null | undefined): string {
  if (!value || !isZonedDateTime(value)) return "";
  return lisbon.format(new Date(value));
}

function lisbonOffset(at: Date): string {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Lisbon", timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const m = part?.match(/GMT([+-]\d{2}:\d{2})/);
  return m ? m[1]! : "Z";
}

/** Start and end of a Lisbon calendar day (today by default), written with Lisbon's offset. */
export function lisbonDayRange(day = new Date()): { from: string; to: string } {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(day);
  const next = new Date(`${ymd}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const nextYmd = next.toISOString().slice(0, 10);
  const fromOffset = lisbonOffset(new Date(`${ymd}T12:00:00Z`));
  const toOffset = lisbonOffset(new Date(`${nextYmd}T12:00:00Z`));
  return { from: `${ymd}T00:00:00${fromOffset}`, to: `${nextYmd}T00:00:00${toOffset}` };
}
