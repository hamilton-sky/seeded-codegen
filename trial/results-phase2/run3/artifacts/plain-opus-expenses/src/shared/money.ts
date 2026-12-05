/** True when a number of euros has no more than two decimals (12.34 yes, 12.345 no). */
export function isWholeCents(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) < 1e-6;
}

export function toCents(euros: number): number {
  return Math.round(euros * 100);
}

/**
 * Reads a number typed into a text input. Empty text gives undefined (missing),
 * text that is not a plain number gives NaN, so the schema reports it.
 */
export function parseNumberInput(text: string): number | undefined {
  const t = text.trim();
  if (t === "") return undefined;
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) return Number.NaN;
  return Number(t);
}

function isoDay(d: Date, utc: boolean): string {
  const y = utc ? d.getUTCFullYear() : d.getFullYear();
  const m = (utc ? d.getUTCMonth() : d.getMonth()) + 1;
  const day = utc ? d.getUTCDate() : d.getDate();
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Today as YYYY-MM-DD; the later of the UTC and local day, so no time zone calls today the future. */
export function today(): string {
  const now = new Date();
  const a = isoDay(now, true);
  const b = isoDay(now, false);
  return a > b ? a : b;
}

export function isRealDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

export function nextDay(text: string): string {
  const d = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return text;
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
