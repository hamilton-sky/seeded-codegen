import { isZonedDateTime } from "../shared/common.ts";

export const ZONE = "Europe/Lisbon";

const partsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function lisbonParts(date: Date) {
  const p: Record<string, string> = {};
  for (const part of partsFmt.formatToParts(date)) p[part.type] = part.value;
  return p;
}

/** Minutes Lisbon is ahead of UTC at that instant. */
function lisbonOffsetMinutes(date: Date): number {
  const p = lisbonParts(date);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
}

/** An instant shown in Lisbon time, with its offset: 2031-04-10T10:30:00+01:00. */
export function toLisbon(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const p = lisbonParts(date);
  const off = lisbonOffsetMinutes(date);
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  const oh = String(Math.floor(abs / 60)).padStart(2, "0");
  const om = String(abs % 60).padStart(2, "0");
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${sign}${oh}:${om}`;
}

/**
 * Reads a filter bound. A value with a zone is taken as is; a plain date or
 * date-time is read as Lisbon time. Returns null when it cannot be read.
 */
export function readBound(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (isZonedDateTime(v)) return v;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h = "00", mi = "00", s = "00"] = m;
  const guess = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  if (Number.isNaN(guess)) return null;
  let utc = guess - lisbonOffsetMinutes(new Date(guess)) * 60_000;
  utc = guess - lisbonOffsetMinutes(new Date(utc)) * 60_000;
  return new Date(utc).toISOString().replace(".000Z", "Z");
}

export function lisbonToday(): string {
  const p = lisbonParts(new Date());
  return `${p.year}-${p.month}-${p.day}`;
}

export function nextDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return next.toISOString().slice(0, 10);
}
