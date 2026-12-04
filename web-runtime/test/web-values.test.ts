// How the UI types and shows the Phase 2 kinds: a date and time in the person's zone, an amount in its currency,
// tags as a comma list. None of it depends on the zone the test runs in. Copied as is into every --ui app
// (test/web-values.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FieldConfig } from "../src/web/runtime/config.ts";
import { coerce, formBody, initialValues, readOnlyText } from "../src/web/runtime/form.ts";
import { formatDateTime, formatMoney, formatPercent, fromLocalInput, joinTags, splitTags, toLocalInput } from "../src/web/runtime/values.ts";

const WHEN: FieldConfig = { name: "startsAt", label: "Starts at", kind: "datetime", required: true };
const PRICE: FieldConfig = { name: "price", label: "Price", kind: "money", required: true, currency: "EUR", scale: 2 };
const YEN: FieldConfig = { name: "fee", label: "Fee", kind: "money", required: false, currency: "JPY", scale: 0 };
const LABELS: FieldConfig = { name: "labels", label: "Labels", kind: "tags", required: false };
const OFF: FieldConfig = { name: "discount", label: "Discount", kind: "percent", required: false };

test("a date and time typed in the person's zone goes to the server as the same UTC instant, and comes back as it was typed", () => {
  const local = "2031-04-10T09:30";
  const sent = fromLocalInput(local);
  assert.match(sent, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/);
  assert.equal(new Date(sent).getTime(), new Date(local).getTime());
  assert.equal(toLocalInput(sent), local);
  assert.equal(toLocalInput("2031-04-10T09:30:15.250Z").slice(-7), ":15.250".padStart(7, "0").slice(-7));
});

test("text that is not a local date and time stays text, so the form's check names it", () => {
  for (const bad of ["tomorrow", "2031-04-10", "2031-13-40T09:30", "2031-04-10T09:30Z"]) assert.equal(fromLocalInput(bad), bad, bad);
  assert.equal(toLocalInput("tomorrow"), "tomorrow");
  assert.equal(toLocalInput(null), "");
});

test("a moment is shown with its zone named", () => {
  assert.match(formatDateTime("2031-04-10T09:30:00.000Z"), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} \S+/);
  assert.equal(formatDateTime("nonsense"), "nonsense");
});

test("money is shown in its currency at the currency's decimals", () => {
  assert.match(formatMoney("12.5", "EUR", 2), /12\.50/);
  assert.match(formatMoney("1200", "JPY", 0), /1,200/);
  assert.equal(formatMoney("", "EUR", 2), "");
  assert.equal(formatMoney("12.50", "NOPE", 2), "12.50");
  assert.equal(formatPercent(12.5), "12.5%");
  assert.equal(formatPercent(null), "");
});

test("tags are typed as a comma list and sent as a list", () => {
  assert.deepEqual(splitTags(" jazz, outdoor ,, "), ["jazz", "outdoor"]);
  assert.equal(joinTags(["a", "b"]), "a, b");
  assert.equal(joinTags(undefined), "");
  assert.deepEqual(coerce(LABELS, "a, b"), ["a", "b"]);
  assert.equal(coerce(LABELS, " , "), undefined);
});

test("coerce: a datetime goes as UTC, money stays the typed text, a percent is a number", () => {
  assert.equal(coerce(WHEN, "2031-04-10T09:30"), fromLocalInput("2031-04-10T09:30"));
  assert.equal(coerce(WHEN, "  "), undefined);
  assert.equal(coerce(PRICE, " 12.50 "), "12.50");
  assert.equal(coerce(PRICE, ""), undefined);
  assert.equal(coerce(OFF, "12.5"), 12.5);
  assert.equal(coerce(OFF, "12.5%"), "12.5%");
});

test("initialValues and formBody round-trip a row of the new kinds", () => {
  const fields = [WHEN, PRICE, LABELS, OFF];
  const row = { id: "1", startsAt: "2031-04-10T09:30:00.000Z", price: "25.00", labels: ["jazz", "live"], discount: 12.5 };
  const values = initialValues(fields, row);
  assert.deepEqual(values, { startsAt: toLocalInput(row.startsAt), price: "25.00", labels: "jazz, live", discount: "12.5" });
  assert.deepEqual(formBody(fields, values, "edit"), { startsAt: row.startsAt, price: "25.00", labels: ["jazz", "live"], discount: 12.5 });
  assert.deepEqual(formBody(fields, { startsAt: "2031-04-10T09:30", price: "", labels: "", discount: "" }, "create"), { startsAt: row.startsAt });
});

test("a field that cannot be changed shows the instant with its zone and the amount in its currency", () => {
  assert.match(readOnlyText(WHEN, toLocalInput("2031-04-10T09:30:00.000Z")), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2} /);
  assert.match(readOnlyText(YEN, "1200"), /1,200/);
  assert.equal(readOnlyText(WHEN, ""), "");
});
