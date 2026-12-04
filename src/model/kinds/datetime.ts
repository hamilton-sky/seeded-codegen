// The datetime kind: an instant, always UTC. The API takes RFC 3339 with an offset (`2031-04-10T09:30:00+02:00`) and
// answers `2031-04-10T07:30:00.000Z`; Postgres stores timestamptz, SQLite ISO text in UTC (so text order is time order).
import { compareRules } from "../compare";
import { type FieldKind, msg, type Normalization, type Rejection, typedZod, zodError } from "../kind-support";
import { datetimeFields, datetimeIndex } from "../sampling";
import { blankRejection } from "./string";

const notAnInstant = (f: { name: string }): Rejection => ({
  family: "date",
  title: `a ${f.name} that is not a date and time is 400`,
  values: ["not-a-date", "2031-02-30T10:00:00Z", "2031-04-10"],
});
const noZone = (f: { name: string }): Rejection => ({ family: "format", title: `a ${f.name} with no time zone is 400`, values: ["2031-04-10T09:30:00", "2031-04-10T09:30"] });

export const datetimeKind: FieldKind = {
  id: "datetime",
  range: "instant",
  runtime: true,
  zodImports: ["datetimeProblem", "normalizeDateTime"],
  zod: (f) =>
    typedZod(f, "string") +
    (f.required ? `.refine((v) => v.trim() !== "", ${zodError(msg.required(f))})` : "") +
    `.refine((v) => datetimeProblem(v) !== "zone", ${zodError(msg.datetimeZone(f))})` +
    `.refine((v) => datetimeProblem(v) === undefined, ${zodError(msg.datetime(f))})` +
    `.transform(normalizeDateTime)`,
  types: { drizzle: "timestampIso", sqlalchemy: "Text", python: "str" },
  drizzleColumn: { from: "column-types", builder: (_f, column) => `timestampIso(${JSON.stringify(column)})` },
  limits: (f) => [
    {
      rule: "format",
      op: ">=",
      value: 0,
      message: msg.datetime(f),
      expr: { sqlite: `length({col}) = 24 AND {col} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]T[0-2][0-9]:[0-5][0-9]:[0-5][0-9].[0-9][0-9][0-9]Z'` },
    },
  ],
  python: (f) => ({
    returns: "str",
    doc: `${f.name}: the TypeScript app's rules, first failing first.`,
    steps: [
      { when: "not isinstance(value, str)", message: msg.wrongType(f) },
      ...(f.required ? [{ when: "rules.js_blank(value)", message: msg.required(f) }] : []),
      { when: `kinds.datetime_problem(value) == "zone"`, message: msg.datetimeZone(f) },
      { when: "kinds.datetime_problem(value) is not None", message: msg.datetime(f) },
    ],
    ret: "kinds.normalize_datetime(value)",
  }),
  control: () => "datetime",
  // Datetime field `i` of row `n` is 2030-01-01 09:00 UTC plus `n × K + i` hours (`K` datetime fields), in declaration
  // order unless a compare rule says otherwise (see datetimeIndex).
  sampleTs: (f, r) => `new Date(Date.UTC(2030, 0, 1, 9 + n * ${datetimeFields(r).length} + ${datetimeIndex(f, r)})).toISOString()`,
  samplePy: (f, r) =>
    `(datetime.datetime(2030, 1, 1, 9, tzinfo=datetime.UTC) + datetime.timedelta(hours=n * ${datetimeFields(r).length} + ${datetimeIndex(f, r)})).isoformat(timespec="milliseconds").replace("+00:00", "Z")`,
  sampleValue: (f, n, r) => new Date(Date.UTC(2030, 0, 1, 9 + n * datetimeFields(r).length + datetimeIndex(f, r))).toISOString(),
  rejections: (f) => [...blankRejection(f), notAnInstant(f), noZone(f)],
  // The instants are in 2031, or at the far end of the calendar for a field a compare rule puts first or last, so the other
  // fields' samples (around 2030) satisfy the rule.
  normalizations: (f, r): Normalization[] => {
    const rules = compareRules(r).filter((x) => x.op !== "ne" && (x.left === f || x.right === f));
    const early = rules.some((x) => (x.left === f) === (x.op === "lt" || x.op === "lte"));
    const late = rules.some((x) => (x.left === f) === (x.op === "gt" || x.op === "gte"));
    const [a, b, c] = late ? ["2999-12-30T23:30:00-01:00", "2999-12-31T00:30Z", "2999-12-31T00:30:00.123456+01:00"] : early ? ["1999-01-01T01:30:00+02:00", "1999-01-01T00:30Z", "1999-01-01T00:30:00.123456+01:00"] : ["2031-04-10T11:30:00+02:00", "2031-04-10T09:30Z", "2031-04-10T09:30:00.123456-01:00"];
    const [x, y, z] = late ? ["2999-12-31T00:30:00.000Z", "2999-12-31T00:30:00.000Z", "2999-12-30T23:30:00.123Z"] : early ? ["1998-12-31T23:30:00.000Z", "1999-01-01T00:30:00.000Z", "1998-12-31T23:30:00.123Z"] : ["2031-04-10T09:30:00.000Z", "2031-04-10T09:30:00.000Z", "2031-04-10T10:30:00.123Z"];
    return [
      { title: `${f.name} is answered in UTC to the millisecond`, send: a, expect: x },
      { title: `${f.name} may leave out its seconds`, send: b, expect: y },
      { title: `${f.name} cuts a fraction to milliseconds`, send: c, expect: z },
    ];
  },
};
