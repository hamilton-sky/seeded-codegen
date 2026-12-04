// The money kind: an amount of one currency. Stored as an integer of minor units (Postgres bigint, SQLite INTEGER, at most
// 2^53 - 1), never a float; the API takes and answers a decimal string at the currency's scale ("12.50" for EUR, "1200"
// for JPY). More decimals than the currency has is refused, not rounded.
import type { ModelField, ModelResource } from "../api-model";
import { decimalOf, minorOf, scaleOf } from "../formats";
import { type FieldKind, msg, type Normalization, numberBounds, type PyStep, type Rejection, type SqlLimit, typedZod, zodError } from "../kind-support";
import { blankRejection } from "./string";

/** The decimals of the field's currency. */
export const scaleFor = (f: ModelField): number => scaleOf(f.currency ?? "EUR");

/** A bound as the minor units of the lowest or highest amount it allows (an exclusive bound moves one unit inside). */
function minorRange(f: ModelField): { lo: number; hi: number } {
  const s = scaleFor(f);
  const at = (v: number | undefined): number | undefined => (v === undefined ? undefined : minorOf(v, s));
  const lo = at(f.min) ?? (at(f.exclusiveMin) !== undefined ? at(f.exclusiveMin)! + 1 : -Number.MAX_SAFE_INTEGER);
  const hi = at(f.max) ?? (at(f.exclusiveMax) !== undefined ? at(f.exclusiveMax)! - 1 : Number.MAX_SAFE_INTEGER);
  return { lo, hi };
}

/** The amount a sample holds: 10 whole units, kept inside the range. */
function sampleMinor(f: ModelField): number {
  const { lo, hi } = minorRange(f);
  return Math.min(Math.max(10 * 10 ** scaleFor(f), lo), hi);
}

/** Each bound as the check of a decimal string in minor units: the test, the message, and the bound's minor value. */
function bounds(f: ModelField): { zod: string; py: string; message: string; rule: string; op: SqlLimit["op"]; minor: number; value: number }[] {
  const s = scaleFor(f);
  const b = numberBounds(f);
  const out: ReturnType<typeof bounds> = [];
  for (const side of ["lower", "upper"] as const) {
    const x = b[side];
    if (!x) continue;
    const minor = minorOf(x.value, s) ?? 0;
    const message = msg.boundMessage(f, side, b);
    const test = side === "lower" ? (x.inclusive ? "<" : "<=") : x.inclusive ? ">" : ">=";
    const rule = side === "lower" ? (x.inclusive ? "min" : "xmin") : x.inclusive ? "max" : "xmax";
    const op = side === "lower" ? (x.inclusive ? ">=" : ">") : x.inclusive ? "<=" : "<";
    const keep = side === "lower" ? (x.inclusive ? ">=" : ">") : x.inclusive ? "<=" : "<";
    out.push({ zod: `.refine((v) => moneyMinor(v, ${s}) ${keep} ${minor}, ${zodError(message)})`, py: `kinds.money_minor(value, ${s}) ${test} ${minor}`, message, rule, op, minor, value: x.value });
  }
  return out;
}

const sampleText = (f: ModelField, n: string): string => {
  const s = scaleFor(f);
  return `${decimalOf(sampleMinor(f), s)}${n}`;
};

export const moneyKind: FieldKind = {
  id: "money",
  runtime: true,
  zodImports: ["moneyProblem", "moneyMinor"],
  zod: (f) => {
    const s = scaleFor(f);
    return (
      typedZod(f, "string") +
      (f.required ? `.refine((v) => v.trim() !== "", ${zodError(msg.required(f))})` : "") +
      `.refine((v) => moneyProblem(v, ${s}) !== "format", ${zodError(msg.money(f, s))})` +
      `.refine((v) => moneyProblem(v, ${s}) !== "decimals", ${zodError(msg.moneyDecimals(f, s))})` +
      `.refine((v) => moneyProblem(v, ${s}) !== "big", ${zodError(msg.moneyTooBig(f))})` +
      bounds(f).map((b) => b.zod).join("")
    );
  },
  range: "money",
  types: { drizzle: "moneyMinorUnits", sqlalchemy: "BigInteger", python: "str" },
  drizzleColumn: {
    from: "column-types",
    builder: (f, column) => `moneyMinorUnits(${scaleFor(f)})(${JSON.stringify(column)})`,
    default: (f) => `sql\`${minorOf(f.default as number | string, scaleFor(f))}\``,
  },
  sqlalchemyType: (f) => `_kinds.Money(${scaleFor(f)})`,
  sqlalchemyDefault: (f) => String(minorOf(f.default as number | string, scaleFor(f))),
  limits: (f) => bounds(f).map((b): SqlLimit => ({ rule: b.rule, op: b.op, value: b.minor, message: b.message })),
  python: (f) => {
    const s = scaleFor(f);
    return {
      returns: "str",
      doc: `${f.name}: the TypeScript app's rules, first failing first.`,
      steps: [
        { when: "not isinstance(value, str)", message: msg.wrongType(f) },
        ...(f.required ? [{ when: "rules.js_blank(value)", message: msg.required(f) }] : []),
        { when: `kinds.money_problem(value, ${s}) == "format"`, message: msg.money(f, s) },
        { when: `kinds.money_problem(value, ${s}) == "decimals"`, message: msg.moneyDecimals(f, s) },
        { when: `kinds.money_problem(value, ${s}) == "big"`, message: msg.moneyTooBig(f) },
        ...bounds(f).map((b): PyStep => ({ when: b.py, message: b.message })),
      ],
      ret: "value",
    };
  },
  control: () => "money",
  // 10 whole units (kept inside the bounds); a unique field adds its row number to the whole part.
  sampleTs: (f) => (f.unique ? `String(${Math.floor(sampleMinor(f) / 10 ** scaleFor(f))} + n)${scaleFor(f) ? ` + ${JSON.stringify(`.${"0".repeat(scaleFor(f))}`)}` : ""}` : JSON.stringify(sampleText(f, ""))),
  samplePy: (f) => (f.unique ? `str(${Math.floor(sampleMinor(f) / 10 ** scaleFor(f))} + n)${scaleFor(f) ? ` + ${JSON.stringify(`.${"0".repeat(scaleFor(f))}`)}` : ""}` : JSON.stringify(sampleText(f, ""))),
  sampleValue: (f, n) => (f.unique ? `${Math.floor(sampleMinor(f) / 10 ** scaleFor(f)) + n}${scaleFor(f) ? `.${"0".repeat(scaleFor(f))}` : ""}` : sampleText(f, "")),
  rejections: (f): Rejection[] => {
    const s = scaleFor(f);
    const out: Rejection[] = [
      ...blankRejection(f),
      { family: "format", title: `a ${f.name} that is not an amount is 400`, values: ["abc", "12,50", "1e3", "$12"] },
      { family: "format", title: `a ${f.name} with more than ${s} decimals is 400`, values: [`1.${"5".repeat(s + 1)}`] },
      { family: "format", title: `a ${f.name} sent as a number is 400`, values: [12.5] },
    ];
    for (const b of bounds(f)) {
      const bad = b.rule === "min" ? b.minor - 1 : b.rule === "max" ? b.minor + 1 : b.minor;
      out.push({ family: "limits", title: `${f.name} rejects ${decimalOf(bad, s)} for ${b.rule === "min" ? "min" : b.rule === "xmin" ? "exclusiveMin" : b.rule === "max" ? "max" : "exclusiveMax"} ${b.value}`, values: [decimalOf(bad, s)] });
    }
    return out;
  },
  normalizations: (f): Normalization[] => {
    const s = scaleFor(f);
    const ok = (minor: number): boolean => minor >= minorRange(f).lo && minor <= minorRange(f).hi;
    const out: Normalization[] = [];
    if (s > 0 && ok(70 * 10 ** (s - 1)) && ok(7 * 10 ** s)) {
      out.push({ title: `${f.name} is answered at ${s} decimals`, send: "7", expect: `7.${"0".repeat(s)}` });
      out.push({ title: `${f.name} keeps ${s} decimals as a string, never a float`, send: `7.${"0".repeat(s - 1)}1`, expect: `7.${"0".repeat(s - 1)}1` });
    } else if (s === 0 && ok(7)) out.push({ title: `${f.name} is answered as a whole amount`, send: "7", expect: "7" });
    return out;
  },
};
