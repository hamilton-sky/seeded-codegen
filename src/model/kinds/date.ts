// The date kind: a calendar date written YYYY-MM-DD, stored as text.
import { article, type FieldKind, type Rejection, zodError } from "../kind-support";
import { dateFields } from "../sampling";
import { blankRejection, stringDoc, stringKind, stringSteps, stringZod } from "./string";

/**
 * The YYYY-MM-DD pattern and a calendar check in one predicate. A date that is not on the calendar (2031-02-30) parses
 * to another day or to NaN (`|| 0` reads 1970-01-01, itself a valid date), so it never reads back as itself;
 * toISOString() never sees NaN, so it cannot throw.
 */
const DATE_CHECK = String.raw`(v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(Date.parse(v) || 0).toISOString().slice(0, 10) === v`;

const notADate = (f: { name: string }): Rejection => ({
  family: "date",
  title: `${article(f.name)} ${f.name} that is not a date is 400`,
  values: ["not-a-date", "2031-02-30"],
});

export const dateKind: FieldKind = {
  ...stringKind,
  id: "date",
  zod: (f) => `${stringZod(f)}.refine(${DATE_CHECK}, ${zodError(`${f.name} must be a date written YYYY-MM-DD`)})`,
  python: (f) => ({ returns: "str", doc: stringDoc(f), steps: [...stringSteps(f), { when: "not rules.is_date(value)", message: `${f.name} must be a date written YYYY-MM-DD` }], ret: "value" }),
  control: () => "date",
  // Date field `i` of row `n` is 2030-01-01 plus `n × K + i` days (`K` date fields on the resource, in UTC), so a row's
  // dates are in declaration order and two rows' dates never meet: hooks such as "end after start" and "no overlap"
  // accept the sample rows.
  sampleTs: (f, r) => {
    const dates = dateFields(r);
    return `new Date(Date.UTC(2030, 0, 1 + n * ${dates.length} + ${dates.indexOf(f)})).toISOString().slice(0, 10)`;
  },
  samplePy: (f, r) => {
    const dates = dateFields(r);
    return `(datetime.date(2030, 1, 1) + datetime.timedelta(days=n * ${dates.length} + ${dates.indexOf(f)})).isoformat()`;
  },
  sampleValue: (f, n, r) => {
    const dates = dateFields(r);
    return new Date(Date.UTC(2030, 0, 1 + n * dates.length + dates.indexOf(f))).toISOString().slice(0, 10);
  },
  rejections: (f) => [...blankRejection(f), notADate(f)],
};

