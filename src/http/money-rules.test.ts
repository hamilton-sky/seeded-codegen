// Money in the business rules: a computed money field, an aggregate over money, and a where on money and datetimes.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { businessErrors } from "./business";
import { validateHouseSpec, type ApiSpec } from "./spec";
import { buildApiModel } from "../model/api-model";

const lines = (computed: unknown[], extra: unknown[] = []): ApiSpec =>
  ({
    resources: [
      { name: "Order", path: "orders", fields: [{ name: "ref", type: "string" }], refs: [], operations: ["create", "list", "get"], filters: [], counters: [],
        aggregates: [{ name: "total", op: "sum", children: "Line", field: "amount" }, { name: "mean", op: "avg", children: "Line", field: "amount" }] },
      { name: "Line", path: "lines", fields: [{ name: "amount", type: "money", currency: "EUR" }, { name: "usd", type: "money", currency: "USD", optional: true }, { name: "seats", type: "integer", min: 1 }, { name: "ratio", type: "number", optional: true }, ...extra],
        refs: [{ resource: "Order", field: "orderId", onDelete: "cascade" }], operations: ["create", "list", "get"], filters: [], counters: [], computed },
    ],
  }) as unknown as ApiSpec;
const says = (spec: ApiSpec, part: string): void => {
  const errors = businessErrors(spec);
  assert.ok(errors.some((e) => e.includes(part)), `${part} in ${JSON.stringify(errors)}`);
};

test("a money computed field adds and subtracts amounts and multiplies an amount by a whole number", () => {
  for (const formula of ["amount * seats", "seats * amount", "amount + amount", "amount - amount * 2", "(amount + amount) * seats", "-amount"])
    assert.deepEqual(businessErrors(lines([{ name: "total", type: "money", currency: "EUR", formula }])), [], formula);
  assert.deepEqual(businessErrors(lines([{ name: "total", type: "money", formula: "amount * 2" }])), [], "EUR when no currency is said");
});

test("a money formula never divides, never multiplies two amounts and never mixes an amount with a whole number or another currency", () => {
  const money = (formula: string, extra: Record<string, unknown> = {}) => lines([{ name: "t", type: "money", currency: "EUR", formula, ...extra }]);
  says(money("amount / 2"), "cannot divide");
  says(money("amount * amount"), "cannot multiply two amounts");
  says(money("amount + seats"), "cannot add or subtract an amount and a whole number");
  says(money("amount * 1.5"), "whole numbers only");
  says(money("seats * 2"), "must work out an amount");
  says(money("amount + usd"), "an amount in USD, in a EUR computed field");
  says(money("amount * ratio"), "a number field; a money formula can use money and integer fields only");
  says(money("amount * nope"), "not a field of Line");
  says(money("amount", { currency: "XYZ" }), 'currency "XYZ" is not a currency');
  says(lines([{ name: "t", type: "number", formula: "seats * 2", currency: "EUR" }]), "currency only applies to a money computed field");
  says(lines([{ name: "t", type: "number", formula: "amount * 2" }]), "a money field; only number and integer fields can be used");
});

test("an aggregate over a money field is money, in that field's currency; over a text field it is refused", () => {
  assert.deepEqual(businessErrors(lines([])), []);
  const model = buildApiModel(lines([]));
  assert.deepEqual(model.resources[0]!.aggs.map((a) => a.currency), ["EUR", "EUR"]);
  const bad = lines([]);
  (bad.resources[0] as unknown as { aggregates: unknown[] }).aggregates = [{ name: "x", op: "sum", children: "Line", field: "ref" }];
  (bad.resources[1] as unknown as { fields: unknown[] }).fields.push({ name: "ref", type: "string" });
  says(bad, "needs a number, integer or money field");
});

test("a where compares money with an amount and a datetime with an instant or now, and refuses tags", () => {
  const spec = (where: unknown): ApiSpec => {
    const s = lines([], [{ name: "at", type: "datetime", optional: true }, { name: "tags", type: "tags", optional: true }]);
    (s.resources[0] as unknown as { aggregates: unknown[] }).aggregates = [{ name: "late", op: "count", children: "Line", where }];
    return s;
  };
  for (const where of [{ amount: { gt: 5 } }, { amount: "12.50" }, { at: { lt: "now" } }, { at: { gte: "2031-04-10T09:30:00+02:00" } }, { at: "2031-04-10T09:30:00Z" }])
    assert.deepEqual(businessErrors(spec(where)), [], JSON.stringify(where));
  says(spec({ amount: { gt: "1.234" } }), "must be an amount");
  says(spec({ at: { gt: "tomorrow" } }), "a date and time with a zone");
  says(spec({ at: "2031-04-10" }), "a date and time with a zone");
  says(spec({ tags: "x" }), "must be a tags");
  says(spec({ ratio: { gt: "x" } }), "must be");
});

test("the house validators accept a money spec end to end", () => {
  assert.deepEqual(validateHouseSpec(lines([{ name: "total", type: "money", currency: "EUR", formula: "amount * seats" }])), []);
});
