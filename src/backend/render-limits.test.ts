import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel } from "../http/generate";
import { validateHouseSpec, type ApiSpec } from "../http/spec";
import { renderDrizzle } from "./render-drizzle";
import { renderRouter } from "./render-express";
import { renderZod } from "./render-zod";
import { renderPydantic } from "./python/render-pydantic";
import { renderRouter as renderPyRouter } from "./python/render-fastapi";
import { renderBackend } from "./render";

const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "limits.spec.json"), "utf8")) as ApiSpec;
const model = buildApiModel(spec);
const shipment = model.resources.find((r) => r.name === "Shipment")!;
const pack = model.resources.find((r) => r.name === "Package")!;

test("the limits fixture is a valid house spec", () => {
  assert.deepEqual(validateHouseSpec(spec), []);
});

test("zod: length and exclusive limits carry messages built from labels", () => {
  const zod = renderZod(shipment, model);
  assert.ok(zod.includes(`.min(3, { error: "Shipment reference needs at least 3 characters" })`), zod);
  assert.ok(zod.includes(`.max(20, { error: "Shipment reference can be at most 20 characters" })`), zod);
  const p = renderZod(pack, model);
  assert.ok(p.includes(`.gt(0, { error: "Length must be more than 0" })`) || p.includes(`.min(0, { error: "Length must be more than 0"`), p);
  assert.ok(p.includes("Width cm must be less than 1000"), p);
});

test("zod: a compare rule is a function over the merged row, used by create, replace and update", () => {
  const zod = renderZod(shipment, model);
  assert.ok(zod.includes("export function crossedShipmentRules(row: Record<string, unknown>)"), zod);
  assert.ok(zod.includes(`error: "Arrival date must be on or after departs", field: "arrives"`), zod);
  assert.ok(zod.includes(`error: "Choose a destination other than the origin", field: "destination"`), zod);
  assert.equal((zod.match(/superRefine/g) ?? []).length, 3, "create, replace and update");
});

test("PATCH checks the compare rules against the row as it will be after the change", () => {
  const router = renderRouter(shipment, model);
  assert.ok(router.includes("crossedShipmentRules({ ...row, ...body })"), router);
  assert.ok(router.includes("throw new HttpError(400, crossed.error, crossed.field)"), router);
  assert.ok(!renderRouter(pack, model).includes("crossedShipmentRules"), "a rule belongs to its own resource");
});

test("the database refuses what the API would: CHECKs for exclusive limits, lengths and compare rules", () => {
  const db = renderDrizzle(pack, model);
  for (const c of ["packages_length_cm_xmin", "packages_width_cm_xmax", "packages_cmp_1"]) assert.ok(db.includes(`check("${c}"`), c);
  assert.ok(db.includes("sql`${t.maxItems} > ${t.minItems}`"), db);
  const ship = renderDrizzle(shipment, model);
  assert.ok(ship.includes("length(${t.reference}) >= 3") && ship.includes("shipments_reference_maxlen"), "length CHECKs");
  assert.ok(ship.includes("shipments_cmp_1"), ship);
});

test("a message map keys each database constraint, so a raw 23514 answers in the field's words", () => {
  const files = renderBackend(model);
  const messages = files.get("src/db/messages.ts")!;
  assert.ok(messages.includes("check:packages_length_cm_xmin"), messages);
  assert.ok(messages.includes("unique:shipments.reference"), messages);
  assert.ok(messages.includes("A shipment with this reference already exists"), messages);
});

test("python: the same messages in pydantic and the router, with the same field", () => {
  const py = renderPydantic(shipment, model);
  assert.ok(py.includes("Shipment reference needs at least 3 characters"), py);
  assert.ok(py.includes("Arrival date must be on or after departs"), py);
  const router = renderPyRouter(shipment, model);
  assert.ok(router.includes("HttpError"), router);
});
