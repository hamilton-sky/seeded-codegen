import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildApiModel } from "./api-model";
import { KINDS, kindOf, REJECTION_FAMILIES, uiControl, type KindId } from "./field-kinds";
import type { ApiSpec } from "../http/spec";

const spec: ApiSpec = {
  resources: [
    {
      name: "Box",
      path: "boxes",
      fields: [
        { name: "label", type: "string" },
        { name: "mail", type: "string", format: "email" },
        { name: "day", type: "string", format: "date" },
        { name: "size", type: "string", values: ["small", "large"] },
        { name: "weight", type: "number", min: 1, max: 9 },
        { name: "count", type: "integer", min: 0 },
        { name: "sealed", type: "boolean", optional: true },
      ],
      refs: [],
      operations: ["create", "list"],
      filters: [],
      counters: [],
    },
  ],
};
const box = buildApiModel(spec).resources[0]!;
const field = (name: string) => box.allFields.find((f) => f.name === name)!;

test("kindOf: a field's type, format and values choose its kind", () => {
  const ids: Record<string, KindId> = { label: "string", mail: "email", day: "date", size: "enum", weight: "number", count: "integer", sealed: "boolean" };
  // Phase 2 kinds are covered in kinds-phase2.test.ts; here only the Phase 1 field set is dispatched.
  for (const [name, id] of Object.entries(ids)) assert.equal(kindOf(field(name)).id, id, name);
  assert.deepEqual(Object.keys(KINDS).sort(), [...Object.values(ids), "datetime", "file", "image", "money", "percent", "phone", "tags", "text", "url"].sort());
});

test("string kind: NUL, blank and the control", () => {
  const f = field("label");
  const k = kindOf(f);
  assert.match(k.zod(f), /^z\.string\(.*\.refine\(\(v\) => !v\.includes\("\\u0000"\).*\.refine\(\(v\) => v\.trim\(\) !== ""/);
  assert.deepEqual(k.python(f).steps.map((s) => s.message), ["Label must be text", "Label can't contain a null character", "Enter a label"]);
  assert.equal(uiControl(f), "text");
  assert.equal(k.types.python, "str");
  assert.deepEqual(k.rejections(f), [{ family: "blank", title: "a blank label is 400", values: ["   "] }]);
  assert.equal(k.sampleTs(f, box), "`label-${n}`");
  assert.equal(k.sampleValue(f, 2, box), "Label 2");
});

test("email kind: the regex, the control and user<n>@example.com", () => {
  const f = field("mail");
  assert.match(kindOf(f).zod(f), /\.regex\(\/\^\[\^\\s@\]\+@/);
  assert.equal(kindOf(f).python(f).steps.at(-1)!.when, "not rules.is_email(value)");
  assert.equal(uiControl(f), "email");
  assert.equal(kindOf(f).sampleValue(f, 3, box), "user3@example.com");
});

test("date kind: the calendar check, the control, the sample dates and its rejection", () => {
  const f = field("day");
  assert.match(kindOf(f).zod(f), /toISOString\(\)\.slice\(0, 10\) === v/);
  assert.equal(uiControl(f), "date");
  assert.equal(kindOf(f).sampleValue(f, 1, box), "2030-01-02");
  assert.equal(kindOf(f).sampleTs(f, box), "new Date(Date.UTC(2030, 0, 1 + n * 1 + 0)).toISOString().slice(0, 10)");
  assert.deepEqual(kindOf(f).rejections(f).map((r) => [r.family, r.title, r.values]), [
    ["blank", "a blank day is 400", ["   "]],
    ["date", "a day that is not a date is 400", ["not-a-date", "2031-02-30"]],
  ]);
});

test("enum kind: one of its values, a select, and a value outside", () => {
  const f = field("size");
  assert.match(kindOf(f).zod(f), /\["small", "large"\]\.includes\(v\)/);
  assert.equal(kindOf(f).python(f).steps.at(-1)!.when, `value not in ("small", "large")`);
  assert.equal(uiControl(f), "select");
  assert.equal(kindOf(f).sampleValue(f, 1, box), "small");
  assert.deepEqual(kindOf(f).rejections(f).at(-1), { family: "values", title: "a size outside its values is 400", values: ["not-one-of-them"] });
});

test("number kind: its bounds in zod, Python and the database CHECKs", () => {
  const f = field("weight");
  const k = kindOf(f);
  assert.match(k.zod(f), /\.min\(1, .*between 1 and 9.*\.max\(9, .*between 1 and 9/);
  assert.deepEqual(k.limits(f), [
    { rule: "min", op: ">=", value: 1, message: "Weight must be between 1 and 9" },
    { rule: "max", op: "<=", value: 9, message: "Weight must be between 1 and 9" },
  ]);
  assert.deepEqual(k.python(f).steps.map((s) => s.when), ["not rules.is_number(value)", "value < 1", "value > 9"]);
  assert.deepEqual(k.types, { drizzle: "doublePrecision", sqlalchemy: "Float", python: "float" });
  assert.equal(uiControl(f), "number");
  assert.equal(k.sampleTs(f, box), "1");
});

test("integer kind: whole numbers within 32 bits", () => {
  const f = field("count");
  const k = kindOf(f);
  assert.match(k.zod(f), /\.int\(.*\.min\(0, .*\.max\(2147483647,/);
  assert.equal(k.python(f).ret, "rules.whole(value)");
  assert.deepEqual(k.limits(f), [{ rule: "min", op: ">=", value: 0, message: "Count must be 0 or more" }]);
  assert.deepEqual(k.types, { drizzle: "integer", sqlalchemy: "Integer", python: "int" });
  assert.equal(uiControl(f), "integer");
  assert.equal(k.sampleValue(f, 1, box), 1);
});

test("boolean kind: true or false", () => {
  const f = field("sealed");
  const k = kindOf(f);
  assert.match(k.zod(f), /^z\.boolean\(/);
  assert.equal(k.python(f).returns, "bool");
  assert.equal(uiControl(f), "boolean");
  assert.equal(k.sampleTs(f, box), "true");
  assert.equal(k.samplePy(f, box), "True");
  assert.deepEqual(k.rejections(f), []);
});

test("the rejection families are listed in the order the test files use", () => {
  assert.deepEqual([...REJECTION_FAMILIES].slice(0, 3), ["blank", "date", "values"]);
});

// ---------- the kinds Phase 2 adds ----------

const wide: ApiSpec = {
  resources: [
    {
      name: "Event",
      path: "events",
      fields: [
        { name: "notes", type: "text", optional: true },
        { name: "startsAt", type: "datetime" },
        { name: "endsAt", type: "datetime" },
        { name: "price", type: "money", currency: "EUR", min: 0 },
        { name: "yen", type: "money", currency: "JPY", optional: true },
        { name: "off", type: "percent", default: 0 },
        { name: "site", type: "url", optional: true },
        { name: "phone", type: "phone", optional: true },
        { name: "labels", type: "tags", optional: true },
        { name: "audience", type: "tags", values: ["a", "b", "c"], minItems: 1, maxItems: 2 },
      ],
      refs: [],
      operations: ["create", "list", "get"],
      filters: [],
      counters: [],
      compare: [{ left: "endsAt", op: "gt", right: "startsAt" }],
    },
  ],
} as unknown as ApiSpec;
const event = buildApiModel(wide).resources[0]!;
const ef = (name: string) => event.allFields.find((f) => f.name === name)!;

test("kindOf: the Phase 2 types are a kind each, with their own control", () => {
  const ids: Record<string, [KindId, string]> = { notes: ["text", "textarea"], startsAt: ["datetime", "datetime"], price: ["money", "money"], off: ["percent", "percent"], site: ["url", "url"], phone: ["phone", "tel"], labels: ["tags", "tags"] };
  for (const [name, [id, control]] of Object.entries(ids)) {
    assert.equal(kindOf(ef(name)).id, id, name);
    assert.equal(uiControl(ef(name)), control, name);
  }
});

test("datetime kind: a zone is required, the answer is UTC, a normalization sends a zone and expects UTC", () => {
  const f = ef("startsAt");
  const k = kindOf(f);
  assert.deepEqual(k.python(f).steps.map((s) => s.message).slice(-2), ["Starts at needs a time zone, like 2031-04-10T09:30:00Z", "Starts at must be a real date and time, written like 2031-04-10T09:30:00Z"]);
  assert.match(k.sampleValue(f, 1, event) as string, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/);
  assert.ok(k.rejections(f).some((r) => r.family === "date"));
  const norms = k.normalizations?.(f, event) ?? [];
  assert.ok(norms.length > 0, "a datetime is normalized to UTC");
  assert.ok(norms.every((n) => String(n.expect).endsWith("Z")));
});

test("datetime samples keep end after start", () => {
  const start = kindOf(ef("startsAt")).sampleValue(ef("startsAt"), 1, event) as string;
  const end = kindOf(ef("endsAt")).sampleValue(ef("endsAt"), 1, event) as string;
  assert.ok(Date.parse(end) > Date.parse(start), `${end} after ${start}`);
});

test("money kind: text at the currency's decimals, never a number; the sample is an amount at that scale", () => {
  const eur = ef("price");
  const jpy = ef("yen");
  assert.match(kindOf(eur).sampleValue(eur, 1, event) as string, /^\d+\.\d{2}$/);
  assert.match(kindOf(jpy).sampleValue(jpy, 1, event) as string, /^\d+$/);
  assert.ok(kindOf(eur).python(eur).steps.some((s) => s.message === "Price can have at most 2 decimals"));
  assert.ok(kindOf(jpy).python(jpy).steps.some((s) => s.message === "Yen must be a whole amount"));
  assert.ok(kindOf(eur).rejections(eur).some((r) => r.family === "format"));
  assert.ok(kindOf(eur).zod(eur).includes("12.50"), "zod names the amount shape");
});

test("tags kind: a list with its limits, the values it may hold, normalized once each", () => {
  const f = ef("audience");
  const k = kindOf(f);
  assert.match(k.zod(f), /z\.array/);
  assert.deepEqual(k.sampleValue(f, 1, event), ["a", "b"]);
  assert.ok(k.rejections(f).some((r) => r.family === "format"));
  assert.ok(k.rejections(f).some((r) => r.family === "values" || r.family === "limits"));
  const free = kindOf(ef("labels")).sampleValue(ef("labels"), 2, event) as string[];
  assert.equal(new Set(free).size, free.length, "the sample tags are distinct");
});

test("text, url, phone and percent kinds: their limits and formats", () => {
  assert.ok(kindOf(ef("notes")).python(ef("notes")).steps.some((s) => s.message === "Notes can be at most 10000 characters"));
  assert.ok(kindOf(ef("site")).python(ef("site")).steps.some((s) => s.message === "Site must be a web address starting with http:// or https://"));
  assert.ok(kindOf(ef("phone")).python(ef("phone")).steps.some((s) => s.message === "Phone must be a phone number, like +44 20 7946 0000"));
  assert.ok(kindOf(ef("off")).python(ef("off")).steps.some((s) => s.message === "Off can have at most 2 decimals"));
});
