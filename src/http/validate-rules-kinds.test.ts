// The Phase 2 data rules against the Phase 2 field kinds: a datetime is an ordered value (an interval, a reading's time), a
// money or percent field is not one these rules read, and the validator says so rather than letting a rule through that
// the generated tests cannot set up. The fixture builds on both backends (see src/fixtures/rules-kinds.spec.json).
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { valueAt } from "../model/rule-scenarios";
import type { ModelField } from "../model/api-model";
import { type ApiSpec, validateHouseSpec } from "./spec";

const load = (): ApiSpec => JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "rules-kinds.spec.json"), "utf8")) as ApiSpec;

test("a no-overlap interval and a monotonic reading may be datetimes", () => {
  assert.deepEqual(validateHouseSpec(load()), []);
});

test("money and percent fields are refused by the rules that order values, with a message that says why", () => {
  for (const type of ["money", "percent"]) {
    const spec = load();
    const slot = spec.resources.find((r) => r.name === "Slot")!;
    slot.fields.push({ name: "amount", type } as never);
    (slot as unknown as { noOverlap: unknown }).noOverlap = { start: "amount", end: "endsAt", per: ["roomId"] };
    const errors = validateHouseSpec(spec);
    assert.ok(errors.some((e) => e.includes(`amount is a ${type} field, which these rules do not read`)), JSON.stringify(errors));
    const reading = load();
    (reading.resources.find((r) => r.name === "Reading")!.monotonic as unknown) = [{ field: "price" }];
    reading.resources.find((r) => r.name === "Reading")!.fields.push({ name: "price", type } as never);
    assert.ok(validateHouseSpec(reading).some((e) => e.includes(`price is a ${type} field, which these rules do not read`)));
  }
});

test("a scenario's datetime values are the k-th hour from 09:00 UTC, written as the API answers them", () => {
  const f = { name: "startsAt", type: "datetime" } as ModelField;
  assert.equal(valueAt(f, 0), "2031-03-01T09:00:00.000Z");
  assert.equal(valueAt(f, 2), "2031-03-01T11:00:00.000Z");
  assert.equal(valueAt(f, 20), "2031-03-02T05:00:00.000Z");
  assert.equal(valueAt({ name: "p", type: "money" } as ModelField, 1), null);
  assert.equal(valueAt({ name: "p", type: "percent" } as ModelField, 1), null);
});
