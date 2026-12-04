import { test } from "node:test";
import { strict as assert } from "node:assert";
import * as msg from "./messages";

const f = (name: string, extra: Record<string, unknown> = {}) => ({ name, ...extra }) as Parameters<typeof msg.fieldLabel>[0];

test("a field is named by its label, else its words; a ref by its parent", () => {
  assert.equal(msg.fieldLabel(f("incidentDate")), "Incident date");
  assert.equal(msg.fieldLabel(f("sku", { label: "SKU" })), "SKU");
  assert.equal(msg.fieldLabel(f("authorId", { isRef: { resource: "Author" } })), "Author");
});

test("required says Enter for text, Choose for a ref or values, and picks a or an", () => {
  assert.equal(msg.required({ ...f("incidentDate"), type: "string" }), "Enter an incident date");
  assert.equal(msg.required({ ...f("title"), type: "string" }), "Enter a title");
  assert.equal(msg.required({ ...f("policyId", { isRef: { resource: "Policy" } }), type: "string" }), "Choose a policy");
  assert.equal(msg.required({ ...f("kind"), type: "string", values: ["a"] }), "Choose a kind");
  assert.equal(msg.required({ ...f("active"), type: "boolean" }), "Choose yes or no for active");
  assert.equal(msg.article("user"), "a");
  assert.equal(msg.article("hour"), "an");
});

test("bounds read as a range when both are the spec's inclusive ones, else one side", () => {
  const lo = { value: 1, inclusive: true, implicit: false };
  const hi = { value: 99, inclusive: true, implicit: false };
  const q = f("quantity");
  assert.equal(msg.boundMessage(q, "lower", { lower: lo, upper: hi }), "Quantity must be between 1 and 99");
  assert.equal(msg.boundMessage(q, "lower", { lower: lo }), "Quantity must be 1 or more");
  assert.equal(msg.boundMessage(q, "lower", { lower: { value: 0, inclusive: false, implicit: false } }), "Quantity must be more than 0");
  assert.equal(msg.boundMessage(q, "upper", { upper: { value: 100, inclusive: false, implicit: false } }), "Quantity must be less than 100");
  assert.equal(msg.boundMessage(q, "upper", { lower: { ...lo, implicit: true }, upper: hi }), "Quantity must be 99 or less");
});

test("lengths are counted in characters, singular for one", () => {
  assert.equal(msg.minLength(f("code"), 1), "Code needs at least 1 character");
  assert.equal(msg.maxLength(f("code"), 8), "Code can be at most 8 characters");
});

test("compare reads in dates or numbers, or is the spec's own message", () => {
  const date = { ...f("arrives", { label: "Arrival date" }), format: "date", type: "string" } as Parameters<typeof msg.compareMessage>[0];
  assert.equal(msg.compareMessage(date, "gte", f("departs")), "Arrival date must be on or after departs");
  const num = { ...f("maxItems"), type: "integer" } as Parameters<typeof msg.compareMessage>[0];
  assert.equal(msg.compareMessage(num, "gt", f("minItems")), "Max items must be more than min items");
  assert.equal(msg.compareMessage(num, "gt", f("minItems"), "Mine"), "Mine");
});

test("unique, missing parent and blocked delete say what happened in the resource's words", () => {
  const shipment = { name: "Shipment" };
  assert.equal(msg.unique(shipment, f("reference")), "A shipment with this reference already exists");
  assert.equal(msg.unique(shipment, f("shipmentReference")), "A shipment with this reference already exists", "a label that starts with the resource name drops it");
  assert.equal(msg.noParent({ name: "OrderLine" }), "There is no order line with that id");
  assert.equal(msg.hasChildren(shipment, { path: "head-coaches" }), "This shipment can't be deleted while it still has head coaches");
});
