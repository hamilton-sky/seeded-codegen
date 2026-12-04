// The value rules of the field kinds beyond text, number, boolean, date and email: datetime, money, url, phone, percent and
// tags. Pure and free of Node and drizzle, so the zod schemas run it on the server and in the browser's forms alike.
// Copied as is into an app that has such a field (src/shared/kinds.ts). The Python app's server/kinds.py is the same
// rules, and the generated contract tests hold the two to one behaviour.

const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(Z|z|[+-]\d{2}:\d{2})$/;
const NO_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/**
 * The instant as it is stored and answered, `YYYY-MM-DDTHH:mm:ss.sssZ` in UTC (fractions cut to milliseconds), or undefined
 * when the text is not a real instant in the years 1000 to 9999.
 */
function instant(text: string): string | undefined {
  const m = RFC3339.exec(text);
  if (!m) return undefined;
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number) as [number, number, number, number, number];
  const s = Number(m[6] ?? 0);
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || s > 59) return undefined;
  const zone = m[8]!.toUpperCase();
  const offset = zone === "Z" ? 0 : (zone[0] === "-" ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6)));
  if (Math.abs(offset) > 23 * 60 + 59) return undefined;
  const day = new Date(Date.UTC(2000, mo - 1, d));
  day.setUTCFullYear(y);
  if (day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) return undefined;
  const at = new Date(Date.UTC(2000, mo - 1, d, h, mi, s, Number((m[7] ?? "").slice(0, 3).padEnd(3, "0"))));
  at.setUTCFullYear(y);
  const out = new Date(at.getTime() - offset * 60_000).toISOString();
  return Number(out.slice(0, 4)) >= 1000 && /^\d{4}-/.test(out) ? out : undefined;
}

/** Why a text is not a date-time: "zone" when it has no offset, "invalid" when it is not one at all, else undefined. */
export function datetimeProblem(text: string): "zone" | "invalid" | undefined {
  if (instant(text) !== undefined) return undefined;
  return NO_ZONE.test(text) ? "zone" : "invalid";
}

/** The date-time as stored: UTC, to the millisecond, with a Z. The text must be one (datetimeProblem). */
export const normalizeDateTime = (text: string): string => instant(text) ?? text;

/** A web address: http or https, a host, no whitespace. */
export const isUrl = (text: string): boolean => /^https?:\/\/[^\s/?#]+[^\s]*$/.test(text);

/** A phone number: 7 to 20 characters of digits, spaces and + - ( ) . with at least 7 digits. */
export const isPhone = (text: string): boolean => text.length >= 7 && text.length <= 20 && /^[0-9 ()+.\-]+$/.test(text) && (text.match(/\d/g) ?? []).length >= 7;

/** At most two decimals, as a percentage is written (15, 12.5, 0.25). */
export const hasTwoDecimals = (value: number): boolean => {
  const x = value * 100;
  return Math.abs(x - Math.round(x)) < 1e-7;
};

/** Why a text is not an amount at `scale` decimals: "format", "decimals" (more than the currency has) or "big" (over 2^53 minor units). */
export function moneyProblem(text: string, scale: number): "format" | "decimals" | "big" | undefined {
  const m = /^-?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return "format";
  if ((m[2] ?? "").length > scale) return "decimals";
  return Number.isSafeInteger(Number(`${m[1]}${(m[2] ?? "").padEnd(scale, "0")}`)) ? undefined : "big";
}

/** The amount in minor units (cents); NaN when the text is not an amount. */
export function moneyMinor(text: string, scale: number): number {
  const m = /^(-?)(\d+)(?:\.(\d*))?$/.exec(text);
  if (!m) return NaN;
  const minor = Number(`${m[2]}${(m[3] ?? "").padEnd(scale, "0").slice(0, scale)}`);
  return m[1] ? -minor : minor;
}

/** The decimal string of an amount in minor units (a number, a bigint or the digits a database answers with): `1250` at 2 is `12.50`. */
export function decimalOfMinor(minor: number | bigint | string, scale: number): string {
  const text = String(minor);
  const sign = text.startsWith("-") ? "-" : "";
  const digits = text.replace(/^-/, "").padStart(scale + 1, "0");
  return `${sign}${digits.slice(0, digits.length - scale)}${scale > 0 ? `.${digits.slice(-scale)}` : ""}`;
}

/** An integer sum divided by a count, rounded half to even: the average of money, in minor units. */
export function divideHalfEven(sum: bigint, count: bigint): bigint {
  let q = sum / count;
  const r = sum % count;
  const twice = (r < 0n ? -r : r) * 2n;
  if (twice > count || (twice === count && q % 2n !== 0n)) q += sum < 0n ? -1n : 1n;
  return q;
}

/** What a tags field is held to; the messages carry `{tag}` where the offending tag goes. */
export type TagRules = { values?: string[]; min: number; max: number; messages: { notOne: string; length: string; min: string; max: string } };

/** The tags as stored: with `values`, each as listed; free tags are trimmed and lowercased. Duplicates collapse, order is kept. */
export function normalizeTags(raw: string[], rules: Pick<TagRules, "values">): string[] {
  const out: string[] = [];
  for (const tag of raw) {
    const t = rules.values ? tag : tag.trim().toLowerCase();
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/** The first thing wrong with a list of tags, as the message, or undefined. */
export function tagsProblem(raw: string[], rules: TagRules): string | undefined {
  for (const tag of raw) {
    if (rules.values) {
      if (!rules.values.includes(tag)) return rules.messages.notOne.replace("{tag}", tag);
    } else if (tag.trim().length < 1 || tag.trim().length > 40 || tag.includes("\u0000")) return rules.messages.length;
  }
  const count = normalizeTags(raw, rules).length;
  if (count < rules.min) return rules.messages.min;
  if (count > rules.max) return rules.messages.max;
  return undefined;
}
