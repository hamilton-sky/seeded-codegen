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
  assert.deepEqual(Object.keys(KINDS).sort(), [...Object.values(ids), "datetime", "money", "percent", "phone", "tags", "text", "url"].sort());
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
