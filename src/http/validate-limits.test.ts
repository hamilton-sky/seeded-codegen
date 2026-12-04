import { test } from "node:test";
import { strict as assert } from "node:assert";
import type { ApiSpec } from "./spec";
import { limitErrors } from "./validate-limits";

const OPS = ["create", "list", "get", "update", "delete"];
/** One resource named Thing with the given fields, and the given extra resource keys. */
const spec = (fields: Record<string, unknown>[], extra: Record<string, unknown> = {}): ApiSpec =>
  ({ resources: [{ name: "Thing", path: "things", fields, refs: [], operations: OPS, filters: [], counters: [], ...extra }] }) as unknown as ApiSpec;

const says = (s: ApiSpec, part: string): void => assert.ok(limitErrors(s).some((e) => e.includes(part)), `${part} in ${JSON.stringify(limitErrors(s))}`);

test("a spec with sound limits and compare rules has no errors", () => {
  const s = spec(
    [{ name: "qty", type: "integer", exclusiveMin: 0, max: 9 }, { name: "a", type: "string", format: "date" }, { name: "b", type: "string", format: "date" }, { name: "code", type: "string", minLength: 2, maxLength: 8 }],
    { compare: [{ left: "b", op: "gte", right: "a" }] },
  );
  assert.deepEqual(limitErrors(s), []);
});

test("exclusive bounds are for numbers, are numbers, and exclude min and max", () => {
  says(spec([{ name: "n", type: "string", exclusiveMin: 0 }]), "Thing.n: exclusiveMin only applies to number or integer fields");
  says(spec([{ name: "n", type: "number", exclusiveMax: "x" }]), "exclusiveMax must be a number");
  says(spec([{ name: "n", type: "number", min: 0, exclusiveMin: 0 }]), "use either min or exclusiveMin, not both");
  says(spec([{ name: "n", type: "number", max: 0, exclusiveMax: 0 }]), "use either max or exclusiveMax, not both");
});

test("limits that leave no value, and a default outside them, are refused", () => {
  says(spec([{ name: "n", type: "integer", exclusiveMin: 1, exclusiveMax: 2 }]), "no integer is more than 1 and less than 2");
  says(spec([{ name: "n", type: "number", exclusiveMin: 5, max: 5 }]), "no number is more than 5 and at most 5");
  says(spec([{ name: "n", type: "number", exclusiveMin: 0, default: 0 }]), "default 0 breaks exclusiveMin 0");
  says(spec([{ name: "s", type: "string", minLength: 3, default: "ab" }]), 'default "ab" breaks minLength 3');
});

test("length limits are for strings, whole, ordered, and fit a unique index", () => {
  says(spec([{ name: "n", type: "number", maxLength: 3 }]), "maxLength only applies to string fields");
  says(spec([{ name: "s", type: "string", maxLength: 0 }]), "maxLength must be a whole number from 1 to 10000");
  says(spec([{ name: "s", type: "string", minLength: 5, maxLength: 4 }]), "minLength 5 is greater than maxLength 4");
  says(spec([{ name: "s", type: "string", format: "date", maxLength: 12 }]), "does not apply to a date");
  says(spec([{ name: "s", type: "string", values: ["a"], minLength: 1 }]), "does not apply to a field with values");
  says(spec([{ name: "s", type: "string", unique: true, maxLength: 900 }]), "maxLength can be at most 800");
});

test("a label is one short line of text", () => {
  says(spec([{ name: "s", type: "string", label: "" }]), "label must be 1 to 60 characters");
  says(spec([{ name: "s", type: "string", label: "x".repeat(61) }]), "label must be 1 to 60 characters");
});

test("compare rules name two comparable fields a client sends, with a known op", () => {
  const f = [{ name: "a", type: "string", format: "date" }, { name: "b", type: "string", format: "date" }, { name: "n", type: "number" }, { name: "t", type: "string" }, { name: "u", type: "string" }];
  says(spec(f, { compare: [{ left: "a", op: "near", right: "b" }] }), "op must be one of lt, lte, gt, gte, ne");
  says(spec(f, { compare: [{ left: "a", op: "lt", right: "zzz" }] }), 'right "zzz" is not a field of Thing');
  says(spec(f, { compare: [{ left: "a", op: "lt", right: "a" }] }), "cannot be compared with itself");
  says(spec(f, { compare: [{ left: "a", op: "lt", right: "n" }] }), "must both be numbers or both be dates");
  says(spec(f, { compare: [{ left: "t", op: "lt", right: "u" }] }), 'texts can only be compared with op "ne"');
  says(spec(f, { compare: [{ left: "a", op: "lt", right: "b", extra: 1 }] }), "unknown key extra");
  says(spec(f, { compare: "a<b" }), "compare must be an array");
  says(spec([...f, { name: "r", type: "string", format: "date", readOnly: true }], { compare: [{ left: "a", op: "lt", right: "r" }] }), "is set by the server");
});
