// The value formats of the Phase 2 field kinds (datetime, money, url, phone, tags) as the generator itself needs them:
// to check a spec's defaults and bounds, to write a `where` literal, to make the samples. The apps carry the same rules
// in their own runtime (backend-runtime/optional/kinds.ts, python-runtime/optional/kinds.py); the contract tests of both
// backends hold the three to one behaviour.

/** The currencies a money field may name, and the decimals each has (ISO 4217's minor unit); every other one has 2. */
const ZERO = ["CLP", "ISK", "JPY", "KRW", "VND"];
const THREE = ["BHD", "JOD", "KWD", "OMR", "TND"];
const TWO = [
  "AED", "ARS", "AUD", "BGN", "BRL", "CAD", "CHF", "CNY", "COP", "CZK", "DKK", "EGP", "EUR", "GBP", "HKD", "HUF", "IDR", "ILS", "INR", "MAD",
  "MXN", "MYR", "NGN", "NOK", "NZD", "PEN", "PHP", "PKR", "PLN", "QAR", "RON", "RSD", "RUB", "SAR", "SEK", "SGD", "THB", "TRY", "TWD", "UAH", "USD", "ZAR",
];
export const CURRENCIES: readonly string[] = [...TWO, ...ZERO, ...THREE].sort();

/** The decimals of a currency: 0 for yen, 3 for dinars, else 2. */
export const scaleOf = (currency: string): number => (ZERO.includes(currency) ? 0 : THREE.includes(currency) ? 3 : 2);

/** The most a money amount may be, in minor units: what a JavaScript number holds exactly (so drizzle's bigint number mode is exact). */
export const MONEY_MAX_MINOR = Number.MAX_SAFE_INTEGER;

/** An amount written as a decimal string at exactly `scale` decimals (`12.50`, `-0.05`, `7` at scale 0). */
export const moneyPattern = (scale: number): RegExp => new RegExp(`^-?\\d+${scale > 0 ? `\\.\\d{${scale}}` : ""}$`);

/** Minor units from a spec number (a bound or a default): undefined when it has more decimals than `scale` or is too big. */
export function minorOf(value: number | string, scale: number): number | undefined {
  const text = typeof value === "number" ? String(value) : value;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m || (m[3] ?? "").length > scale) return undefined;
  const minor = Number(`${m[2]}${(m[3] ?? "").padEnd(scale, "0")}`);
  return Number.isSafeInteger(minor) ? (m[1] ? -minor : minor) : undefined;
}

/** A decimal string at `scale` decimals from minor units. */
export function decimalOf(minor: number, scale: number): string {
  const sign = minor < 0 ? "-" : "";
  const digits = String(Math.abs(minor)).padStart(scale + 1, "0");
  return `${sign}${digits.slice(0, digits.length - scale)}${scale > 0 ? `.${digits.slice(-scale)}` : ""}`;
}

/** An RFC 3339 date-time with an offset: `2031-04-10T09:30:00Z`, `2031-04-10T09:30+02:00` (seconds optional, any fraction). */
const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|z|[+-]\d{2}:\d{2})$/;
/** The same without the offset: refused with its own message. */
export const NO_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/**
 * The instant as the apps store and answer it, `YYYY-MM-DDTHH:mm:ss.sssZ` in UTC (fractions cut to milliseconds), or
 * undefined when the text is not a real instant in the years 1000 to 9999.
 */
export function normalizeDateTime(text: string): string | undefined {
  const m = RFC3339.exec(text);
  if (!m) return undefined;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number) as [number, number, number, number, number];
  const s = Number(m[6] ?? 0);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return undefined;
  const off = m[8]!.toUpperCase() === "Z" ? 0 : (m[8]![0] === "-" ? -1 : 1) * (Number(m[8]!.slice(1, 3)) * 60 + Number(m[8]!.slice(4, 6)));
  if (Math.abs(off) > 23 * 60 + 59) return undefined;
  const day = new Date(Date.UTC(2000, mo - 1, d));
  day.setUTCFullYear(y);
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return undefined;
  const ms = Number((m[7] ?? "").slice(0, 3).padEnd(3, "0"));
  const at = new Date(Date.UTC(2000, mo - 1, d, h, mi, s, ms));
  at.setUTCFullYear(y);
  const t = at.getTime() - off * 60_000;
  const out = new Date(t).toISOString();
  return /^\d{4}-/.test(out) && Number(out.slice(0, 4)) >= 1000 ? out : undefined;
}

/** A web address: http or https, a host, no whitespace. */
export const URL_PATTERN = /^https?:\/\/[^\s/?#]+[^\s]*$/;
/** Characters a phone number may hold. */
export const PHONE_PATTERN = /^[0-9 ()+.\-]+$/;
export const isPhone = (v: string): boolean => v.length >= 7 && v.length <= 20 && PHONE_PATTERN.test(v) && (v.match(/\d/g) ?? []).length >= 7;

/** The tags of a free-tags field as stored: trimmed, lowercased, each 1 to 40 characters, no duplicates. */
export const TAG_MAX_LENGTH = 40;
/** The most tags a field holds when the spec says nothing. */
export const TAGS_DEFAULT_MAX = 20;

/** The form a `where` value takes in the database: an instant in UTC, an amount at its scale; any other value as written. */
export function storedLiteral(type: string, currency: string | undefined, value: unknown): unknown {
  if (type === "datetime" && typeof value === "string") return normalizeDateTime(value) ?? value;
  if (type === "money" && (typeof value === "number" || typeof value === "string")) {
    const scale = scaleOf(currency ?? "EUR");
    const minor = minorOf(value, scale);
    return minor === undefined ? value : decimalOf(minor, scale);
  }
  return value;
}
