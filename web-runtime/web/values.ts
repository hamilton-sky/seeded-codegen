// How the UI shows and types the Phase 2 kinds: a date and time in the person's zone, an amount in its currency,
// tags as a comma list. Pure (Intl and Date only), so node --test can run it. The server's values are always UTC
// instants, decimal strings and arrays; only this file knows the browser's zone. Copied as is into every --ui app
// (src/web/runtime/values.ts).

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** A date and time value from a stored instant (RFC 3339 with an offset), or undefined when it is not one. */
function instant(iso: unknown): Date | undefined {
  if (typeof iso !== "string") return undefined;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** The name of the browser's zone for this instant: `UTC`, `GMT+2`, `PST`. */
export function zoneName(d: Date): string {
  const part = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName");
  return part?.value ?? "";
}

/** A stored instant as the person reads it: `2031-04-10 09:30 UTC`, in the browser's zone with the zone named. */
export function formatDateTime(iso: unknown): string {
  const d = instant(iso);
  if (d === undefined) return String(iso ?? "");
  const date = `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}${d.getSeconds() === 0 ? "" : `:${pad(d.getSeconds())}`}`;
  return `${date} ${time} ${zoneName(d)}`;
}

/** A stored instant as a datetime-local input holds it (the browser's zone, no offset); other text is returned as it is. */
export function toLocalInput(iso: unknown): string {
  const d = instant(iso);
  if (d === undefined) return typeof iso === "string" ? iso : "";
  const seconds = d.getSeconds() === 0 && d.getMilliseconds() === 0 ? "" : `:${pad(d.getSeconds())}${d.getMilliseconds() === 0 ? "" : `.${pad(d.getMilliseconds(), 3)}`}`;
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}${seconds}`;
}

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/;

/** What a datetime-local input holds as the UTC instant the server stores; text that is not a local date and time stays text, so zod names it. */
export function fromLocalInput(text: string): string {
  if (!LOCAL.test(text)) return text;
  const d = new Date(text);
  return Number.isNaN(d.getTime()) ? text : d.toISOString();
}

/** An amount (a decimal string at the currency's scale) in its currency: `€12.50`, `¥1,200`. */
export function formatMoney(value: unknown, currency: string, scale: number): string {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value : "";
  if (text === "") return "";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: scale, maximumFractionDigits: scale }).format(text as unknown as number);
  } catch {
    return text;
  }
}

/** A percent as shown: `12.5%`. */
export function formatPercent(value: unknown): string {
  return value === null || value === undefined ? "" : `${String(value)}%`;
}

/** The tags a comma list holds: trimmed, empty ones dropped, order kept (the server removes duplicates). */
export function splitTags(text: string): string[] {
  return text.split(",").map((t) => t.trim()).filter((t) => t !== "");
}

/** Tags as the control holds them. */
export const joinTags = (value: unknown): string => (Array.isArray(value) ? value.join(", ") : "");
