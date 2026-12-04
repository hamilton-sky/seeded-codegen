import { test } from "node:test";
import { strict as assert } from "node:assert";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateHouseSpec } from "../http/spec";
import { adoptOpenApi } from "./openapi";
import type { AdoptResult, ReportEntry } from "./types";

const FIXTURES = join(__dirname, "..", "..", "src", "adopt", "fixtures");
const where = (r: AdoptResult, level: ReportEntry["level"], at: string): ReportEntry[] => r.report.filter((e) => e.level === level && e.where === at);
const text = (r: AdoptResult, level: ReportEntry["level"], at: string): string => where(r, level, at).map((e) => e.message).join(" | ");
/** A resource as the spec has it with the arrays a resource always carries. */
const res = (o: Record<string, unknown>) => ({ filters: [], counters: [], ...o });

test("a petstore-style OpenAPI 3.0 YAML document adopts to the expected spec", async () => {
  const r = await adoptOpenApi(join(FIXTURES, "petstore30.yaml"));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(validateHouseSpec(r.spec), []);
  assert.deepEqual(r.spec, {
    resources: [
    res({"name": "Pet", "path": "pets", "id": {"type": "integer"},  "operations": ["create", "list", "get", "replace", "update", "delete"], "filters": ["species", "ownerId", "status"], "actions": [{"name": "vaccinate"}], "stateMachine": {"field": "status", "transitions": [{"name": "adopt", "from": ["available", "pending"], "to": "adopted"}]}, "sort": {"field": "name"}, "paginate": {"defaultLimit": 25, "maxLimit": 200}, "fields": [{"name": "name", "type": "string", "minLength": 1, "maxLength": 40}, {"name": "species", "type": "string", "values": ["dog", "cat", "bird"]}, {"name": "age", "type": "integer", "min": 0, "max": 40, "optional": true}, {"name": "weight", "type": "number", "exclusiveMin": 0, "optional": true}, {"name": "status", "type": "string", "values": ["available", "pending", "adopted"], "default": "available"}, {"name": "contact", "type": "string", "optional": true, "format": "email"}, {"name": "born", "type": "string", "optional": true, "format": "date"}, {"name": "registeredAt", "type": "string", "optional": true}, {"name": "nickname", "type": "string", "optional": true}, {"name": "microchip", "type": "string", "optional": true}], "refs": [{"resource": "Owner", "field": "ownerId", "onDelete": "restrict", "nestedList": true}]}),
    res({"name": "Owner", "path": "owners", "id": {"type": "integer"},  "operations": ["create", "list", "get"], "fields": [{"name": "fullName", "type": "string"}, {"name": "phone", "type": "string", "optional": true}], "refs": []}),
    ],
    auth: { roles: [], custom: true },
  });
});

test("the 3.0 report: transitions are guesses, uploads and ranges are not adopted, held-back keys are listed", async () => {
  const r = await adoptOpenApi(join(FIXTURES, "petstore30.yaml"));
  assert.match(text(r, "guess", "POST /pets/{id}/adopt"), /transition adopt of status: available, pending -> adopted.*Confirm/);
  assert.match(text(r, "guess", "POST /pets/{id}/vaccinate"), /custom action vaccinate/);
  assert.match(text(r, "unmapped", "POST /pets/{id}/photo"), /file upload/);
  assert.match(text(r, "unmapped", "GET /store/inventory"), /not adopted/);
  assert.match(text(r, "unmapped", "Pet.tags"), /array/);
  assert.match(text(r, "unmapped", "Pet.details"), /nested object/);
  assert.match(text(r, "unmapped", "Pet.kind"), /oneOf/);
  assert.match(text(r, "unmapped", "Pet.microchip"), /pattern/);
  assert.match(text(r, "unmapped", "Pet.updatedAt"), /updated-at/);
  assert.match(text(r, "unmapped", "GET /pets ?ageMin"), /range filter/);
  assert.match(text(r, "unmapped", "GET /pets ?q"), /Search/);
  assert.match(text(r, "unmapped", "GET /pets ?color"), /not the name of a field/i);
  assert.match(text(r, "unmapped", "securitySchemes.oauth"), /oauth2/);
  assert.match(text(r, "guess", "securitySchemes.bearerAuth"), /identify\(\)/);
  assert.match(text(r, "guess", "GET /pets ?limit/offset"), /bare array/);
  assert.match(text(r, "guess", "GET /pets ?sort"), /sort by name/);
  assert.equal(where(r, "mapped", "Pet.ownerId").length, 1, "the nested list route confirms the ref");
  const held = r.report.filter((e) => e.level === "pending").map((e) => `${e.where} ${e.message.split(":")[0]}`);
  assert.deepEqual(held, ["Pet.registeredAt Field.format"], "Resource.id is a spec key now; only the date-time format is held back");
  assert.ok(!held.some((w) => /Field\.(minLength|maxLength|exclusiveMin|exclusiveMax)/.test(w)), "the lengths and strict bounds are in the spec now, not held back");
  const ext = (r.extended as { resources: Record<string, any>[] }).resources.find((x) => x.name === "Pet")!;
  assert.deepEqual(r.spec.resources.find((x) => x.name === "Pet")!.id, { type: "integer" });
  assert.equal(ext.fields.find((f: any) => f.name === "weight").exclusiveMin, 0, "3.0's exclusiveMinimum: true next to minimum");
});

test("an OpenAPI 3.1 JSON document adopts to the expected spec", async () => {
  const r = await adoptOpenApi(join(FIXTURES, "library31.json"));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(validateHouseSpec(r.spec), []);
  assert.deepEqual(r.spec, {
    resources: [
    res({"name": "Book", "path": "books", "id": {"type": "uuid"},  "operations": ["create", "list", "get", "delete"], "filters": ["status", "authorId"], "actions": [{"name": "lose"}], "stateMachine": {"field": "status", "transitions": [{"name": "borrow", "from": ["available", "lost"], "to": "borrowed"}]}, "paginate": {"defaultLimit": 10, "maxLimit": 50}, "fields": [{"name": "title", "type": "string", "minLength": 1, "maxLength": 200}, {"name": "isbn", "type": "string", "optional": true}, {"name": "status", "type": "string", "values": ["available", "borrowed", "lost"], "default": "available"}, {"name": "copies", "type": "integer", "max": 99, "min": 1}, {"name": "rating", "type": "number", "exclusiveMin": 0, "exclusiveMax": 5.5, "optional": true}, {"name": "published", "type": "string", "optional": true, "format": "date"}, {"name": "cover", "type": "string", "optional": true}], "refs": [{"resource": "Author", "field": "authorId", "onDelete": "restrict", "nestedList": true}]}),
    res({"name": "Author", "path": "authors", "id": {"type": "uuid"},  "operations": ["create", "list", "get"], "fields": [{"name": "name", "type": "string"}, {"name": "born", "type": "string", "optional": true, "format": "date"}], "refs": []}),
    ],
    auth: { roles: [], custom: true },
  });
});

test("the 3.1 report: numeric exclusive bounds, type arrays, allOf, nested routes, webhooks", async () => {
  const r = await adoptOpenApi(join(FIXTURES, "library31.json"));
  const ext = (r.extended as { resources: Record<string, any>[] }).resources;
  const book = ext.find((x) => x.name === "Book")!;
  const f = (n: string) => book.fields.find((x: any) => x.name === n);
  assert.equal(f("copies").min, 1, "exclusiveMinimum 0 on an integer is min 1");
  assert.equal(f("rating").exclusiveMin, 0);
  assert.equal(f("rating").exclusiveMax, 5.5);
  assert.equal(f("isbn").optional, true, "type [string, null] is optional");
  assert.deepEqual(ext.find((x) => x.name === "Author")!.fields.map((x: any) => x.name), ["name", "born"], "allOf is flattened");
  assert.deepEqual(book.id, { type: "uuid" });
  assert.match(text(r, "guess", "POST /books/{id}/borrow"), /transition borrow of status: available, lost -> borrowed/);
  assert.match(text(r, "guess", "POST /books/{id}/lose"), /custom action lose/);
  assert.match(text(r, "guess", "Book.status"), /first value "available"/);
  assert.match(text(r, "unmapped", "GET /books/{id}/borrower"), /not a resource/);
  assert.match(text(r, "unmapped", "GET /reports/overdue"), /not adopted/);
  assert.match(text(r, "unmapped", "webhooks"), /not adopted/);
  assert.match(text(r, "unmapped", "GET /books ?page"), /Page-number/);
  assert.match(text(r, "info", "Book.cover"), /format uri/);
  assert.match(text(r, "guess", "securitySchemes.session"), /cookie/);
  assert.equal(where(r, "mapped", "GET /books ?limit/offset").length, 1, "an {items, total} list is the house shape: no guess");
});

test("a document that is not OpenAPI 3 is refused with the parser's reason", async () => {
  await assert.rejects(adoptOpenApi({ swagger: "2.0", info: { title: "x", version: "1" }, paths: {} }), /Swagger 2|Only OpenAPI 3|swagger|openapi/i);
  await assert.rejects(adoptOpenApi({ openapi: "3.0.0", info: { title: "x" }, paths: {} }), /version|required/i);
  const dir = mkdtempSync(join(tmpdir(), "adopt-oa-"));
  try {
    const bad = join(dir, "bad.yaml");
    writeFileSync(bad, "openapi: 3.0.0\ninfo: [unclosed\n");
    await assert.rejects(adoptOpenApi(bad));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a document with no resources is a refusal, not an empty spec", async () => {
  const r = await adoptOpenApi({ openapi: "3.1.0", info: { title: "x", version: "1" }, paths: { "/health": { get: { responses: { "200": { description: "ok" } } } } } });
  assert.equal(r.spec.resources.length, 0);
  assert.match(r.errors[0]!, /Nothing could be adopted/);
});

test("x- hints from renderOpenApi are read back; without them the same routes are guesses", async () => {
  const base = {
    openapi: "3.1.0",
    info: { title: "x", version: "1" },
    paths: {
      "/orders": { post: { requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } } }, responses: { "201": { description: "ok" } } } },
      "/orders/{id}": { get: { responses: { "200": { description: "ok", content: { "application/json": { schema: { $ref: "#/components/schemas/Order" } } } } } } },
      "/orders/{id}/settle": { post: { "x-transition": { from: ["open"], to: "closed" }, responses: { "200": { description: "ok" } } } },
    },
    components: { schemas: { Order: { type: "object", required: ["name"], properties: { name: { type: "string", "x-unique": true }, status: { type: "string", enum: ["open", "closed"], default: "open", readOnly: true } } } } },
  };
  const hinted = await adoptOpenApi(base);
  const order = hinted.spec.resources[0]!;
  assert.deepEqual(order.stateMachine, { field: "status", transitions: [{ name: "settle", from: ["open"], to: "closed" }] });
  assert.equal(order.fields[0]!.unique, true);
  assert.equal(where(hinted, "guess", "POST /orders/{id}/settle").length, 0);
  const plain = structuredClone(base) as any;
  delete plain.paths["/orders/{id}/settle"].post["x-transition"];
  const guessed = await adoptOpenApi(plain);
  assert.deepEqual(guessed.spec.resources[0]!.actions, [{ name: "settle" }], "no x-transition, and no verb that names a state: a custom action");
});
