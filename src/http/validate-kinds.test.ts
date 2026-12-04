import { test } from "node:test";
import { strict as assert } from "node:assert";
import type { ApiSpec } from "./spec";
import { kindErrors } from "./validate-kinds";

const one = (fields: unknown[], extra: Record<string, unknown> = {}): ApiSpec =>
  ({ resources: [{ name: "Thing", path: "things", fields, refs: [], operations: ["create", "list", "get"], filters: [], counters: [], ...extra }] }) as unknown as ApiSpec;
const says = (spec: ApiSpec, part: string): void => {
  const errors = kindErrors(spec);
  assert.ok(errors.some((e) => e.includes(part)), `${part} in ${JSON.stringify(errors)}`);
};
const quiet = (spec: ApiSpec): void => assert.deepEqual(kindErrors(spec), []);

test("a spec with every kind, used as intended, has nothing to say", () => {
  quiet(one([
    { name: "title", type: "string" }, { name: "notes", type: "text", optional: true }, { name: "startsAt", type: "datetime" },
    { name: "price", type: "money", currency: "EUR", min: 0, max: 999.99, default: "1.50" }, { name: "site", type: "url", optional: true },
    { name: "phone", type: "phone", optional: true }, { name: "off", type: "percent", min: 0, max: 50, default: 5 },
    { name: "labels", type: "tags", optional: true, maxItems: 5 }, { name: "audience", type: "tags", values: ["a", "b"], minItems: 1 },
  ], { filters: ["off", "phone"], sort: { field: "startsAt" } }));
});

test("a money field needs a known currency, and its bounds and default are amounts at its decimals", () => {
  says(one([{ name: "p", type: "money" }]), "a money field needs a currency");
  says(one([{ name: "p", type: "money", currency: "XYZ" }]), "a money field needs a currency");
  says(one([{ name: "p", type: "money", currency: "EUR", min: 0.005 }]), "min must be an amount with at most 2 decimals");
  says(one([{ name: "p", type: "money", currency: "JPY", max: "1.5" }]), "max must be an amount with at most 0 decimals");
  says(one([{ name: "p", type: "money", currency: "EUR", default: "1.234" }]), "default must be an amount");
  says(one([{ name: "p", type: "money", currency: "EUR", min: 5, default: "1.00" }]), "is below min");
  says(one([{ name: "p", type: "money", currency: "EUR", max: 5, default: "9.00" }]), "is above max");
  says(one([{ name: "p", type: "string", currency: "EUR" }]), "currency only applies to a money field");
});

test("a percent is 0 to 100 with two decimals unless its limits say otherwise", () => {
  says(one([{ name: "p", type: "percent", min: 0.001 }]), "at most 2 decimals");
  says(one([{ name: "p", type: "percent", default: 12.345 }]), "default must be a number with at most 2 decimals");
  says(one([{ name: "p", type: "percent", min: 10, max: 5 }]), "no percentage is between 10 and 5");
  says(one([{ name: "p", type: "percent", max: 50, default: 60 }]), "default 60 is outside the limits");
  says(one([{ name: "p", type: "percent", min: 1, exclusiveMin: 1 }]), "use either min or exclusiveMin");
});

test("a datetime has no default and no length or number limits; a phone has no length limits; a url is at most 2048 characters", () => {
  says(one([{ name: "d", type: "datetime", default: "2031-04-10T09:30:00Z" }]), "a datetime has no default");
  says(one([{ name: "d", type: "datetime", min: 1 }]), "min does not apply to a datetime");
  says(one([{ name: "p", type: "phone", maxLength: 10 }]), "a phone number is 7 to 20 characters");
  says(one([{ name: "u", type: "url", maxLength: 3000 }]), "a web address is at most 2048 characters");
  says(one([{ name: "u", type: "url", default: "example.com" }]), "default must be a web address");
  says(one([{ name: "p", type: "phone", default: "123" }]), "default must be a phone number");
});

test("tags: limits, values and defaults", () => {
  says(one([{ name: "t", type: "tags", default: [] }]), "tags have no default");
  says(one([{ name: "t", type: "tags", maxItems: 0 }]), "maxItems must be a whole number from 1 to 50");
  says(one([{ name: "t", type: "tags", minItems: 3, maxItems: 2 }]), "minItems 3 is more than maxItems 2");
  says(one([{ name: "t", type: "tags", values: ["a", "a"] }]), "values lists a tag twice");
  says(one([{ name: "t", type: "tags", values: [" a"] }]), "no leading, trailing or repeated whitespace");
  says(one([{ name: "t", type: "tags", values: ["a"], minItems: 2 }]), "is more than the 1 values there are");
  says(one([{ name: "t", type: "tags", values: "a" }]), "values must be an array of strings");
  says(one([{ name: "t", type: "string", minItems: 1 }]), "minItems only applies to a tags field");
  says(one([{ name: "t", type: "tags", unique: true }]), "a tags field cannot be unique");
  says(one([{ name: "t", type: "text", unique: true }]), "a text field cannot be unique");
});

test("text, datetime, money and tags have no exact-match filter, and tags and text do not sort", () => {
  const fields = [{ name: "n", type: "text" }, { name: "d", type: "datetime" }, { name: "m", type: "money", currency: "EUR" }, { name: "t", type: "tags" }];
  for (const name of ["n", "d", "m", "t"]) says(one(fields, { filters: [name] }), `filter "${name}"`);
  // An instant and an amount are filtered by range (and a percent, a plain number, by anything a number takes).
  for (const name of ["d", "m"]) quiet(one(fields, { filters: [{ field: name, match: "range" }] }));
  says(one(fields, { filters: [{ field: "d", match: "any" }] }), 'filter "d"');
  says(one(fields, { sort: { field: "t" } }), "has no order to sort by");
  says(one(fields, { sort: { field: "n" } }), "has no order to sort by");
  quiet(one(fields, { sort: { field: "d" } }));
});
