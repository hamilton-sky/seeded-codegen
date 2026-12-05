import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, addMonths, isIsoDate } from "../src/shared/dates.ts";
import { isWholeCents } from "../src/shared/money.ts";
import { contractFormSchema } from "../src/shared/contracts.ts";
import { isHttpUrl } from "../src/shared/suppliers.ts";

test("addMonths clamps to the last day of a shorter month", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2026-11-15", 3), "2027-02-15");
  assert.equal(addMonths("2026-03-31", 12), "2027-03-31");
});

test("addDays crosses month and year boundaries", () => {
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(addDays("2026-02-27", 1), "2026-02-28");
  assert.equal(addDays("2026-12-31", -60), "2026-11-01");
});

test("isIsoDate rejects impossible dates", () => {
  assert.ok(isIsoDate("2028-02-29"));
  assert.ok(!isIsoDate("2026-02-29"));
  assert.ok(!isIsoDate("2026-1-5"));
});

test("money must be whole cents", () => {
  assert.ok(isWholeCents(1200.5));
  assert.ok(isWholeCents(0));
  assert.ok(!isWholeCents(1.005));
});

test("website must be http or https", () => {
  assert.ok(isHttpUrl("https://example.com"));
  assert.ok(isHttpUrl("http://example.com/path"));
  assert.ok(!isHttpUrl("example.com"));
  assert.ok(!isHttpUrl("ftp://example.com"));
  assert.ok(!isHttpUrl("https://"));
});

const validContract = {
  supplierId: "s1",
  title: "Laundry service",
  annualValue: 1200.5,
  startDate: "2026-01-01",
  endDate: "2027-01-01",
  owner: "ops@example.com",
};

test("a valid contract passes the form schema", () => {
  assert.ok(contractFormSchema.safeParse(validContract).success);
});

test("a title of 2 characters is refused, with the field named", () => {
  const r = contractFormSchema.safeParse({ ...validContract, title: "ab" });
  assert.equal(r.success, false);
  if (!r.success) assert.equal(r.error.issues[0].path[0], "title");
});

test("notes over 5000 characters are refused", () => {
  const r = contractFormSchema.safeParse({ ...validContract, notes: "x".repeat(5001) });
  assert.equal(r.success, false);
});

test("annual value above 10 million is refused", () => {
  const r = contractFormSchema.safeParse({ ...validContract, annualValue: 10_000_001 });
  assert.equal(r.success, false);
});
