import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openTestPg } from "./pglite-testkit";
import { adoptNorm } from "./emit";
import { introspectPostgres } from "./db/postgres";
import { validateHouseSpec } from "../http/spec";
import { renderBackend } from "../backend/render";
import { buildApiModel } from "../model/api-model";
import type { AdoptResult, ReportEntry } from "./types";

const FIXTURES = join(__dirname, "..", "..", "src", "adopt", "fixtures");

/** Runs the DDL in an in-process Postgres (PGlite 0.6.1, the version the generated apps use) and adopts it. */
async function adoptDdl(ddl: string, schema?: string): Promise<AdoptResult> {
  const db = openTestPg();
  try {
    await db.exec(ddl);
    return adoptNorm(await introspectPostgres((sql, params) => db.query(sql, params), schema));
  } finally {
    await db.close();
  }
}
const where = (r: AdoptResult, level: ReportEntry["level"], at: string): ReportEntry[] => r.report.filter((e) => e.level === level && e.where === at);

test("a hand-written shop schema adopts to the expected spec", async () => {
  const r = await adoptDdl(readFileSync(join(FIXTURES, "shop.pg.sql"), "utf8"));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(validateHouseSpec(r.spec), []);
  const OPS = ["create", "list", "get", "update", "delete"];
  const res = (o: Record<string, unknown>) => ({ operations: OPS, filters: [], counters: [], ...o });
  assert.deepEqual(
    r.spec.resources,
    [
      res({"name": "Category", "path": "categories", "id": {"type": "integer"}, "fields": [{"name": "name", "type": "string"}, {"name": "parentId", "type": "integer", "optional": true}], "refs": []}),
      res({"name": "Customer", "path": "customers", "id": {"type": "integer"}, "fields": [{"name": "email", "type": "string", "unique": true, "maxLength": 255}, {"name": "fullName", "type": "string", "unique": true}, {"name": "loyaltyPoints", "type": "integer", "min": 0, "default": 0}], "refs": []}),
      res({"name": "LineTotal", "path": "line-totals", "id": {"type": "integer"}, "computed": [{"name": "total", "type": "number", "formula": "qty * unit"}], "fields": [{"name": "qty", "type": "integer"}, {"name": "unit", "type": "number"}], "refs": []}),
      res({"name": "Order", "path": "orders", "id": {"type": "uuid"}, "fields": [{"name": "status", "type": "string", "values": ["pending", "paid", "shipped", "cancelled"], "default": "pending"}, {"name": "priority", "type": "string", "values": ["low", "normal", "high"], "default": "normal"}, {"name": "placedAt", "type": "string", "optional": true}, {"name": "note", "type": "string", "optional": true, "maxLength": 500}], "refs": [{"resource": "Customer", "field": "customerId", "onDelete": "cascade"}, {"resource": "Customer", "field": "approverId", "onDelete": "restrict"}]}),
      res({"name": "Product", "path": "products", "id": {"type": "text", "column": "sku"}, "fields": [{"name": "title", "type": "string", "maxLength": 120}, {"name": "price", "type": "number", "exclusiveMin": 0}, {"name": "rating", "type": "number", "min": 0, "max": 5, "optional": true}, {"name": "active", "type": "boolean", "default": true}, {"name": "launched", "type": "string", "optional": true, "format": "date"}, {"name": "weightGrams", "type": "integer", "min": 1, "max": 50000, "optional": true}], "refs": []}),
      res({"name": "Shipment", "path": "shipments", "id": {"type": "integer"}, "fields": [{"name": "carrier", "type": "string"}, {"name": "trackingCode", "type": "string", "optional": true}, {"name": "costAmount", "type": "number", "default": 0}, {"name": "shippedAt", "type": "string", "optional": true}], "refs": [{"resource": "Order", "field": "orderId", "onDelete": "restrict"}]}),
    ],
  );
});

test("the shop report refuses what it cannot make and says why", async () => {
  const r = await adoptDdl(readFileSync(join(FIXTURES, "shop.pg.sql"), "utf8"));
  assert.match(where(r, "refused", "open_orders")[0]!.message, /view/i);
  assert.match(where(r, "refused", "order_lines")[0]!.message, /composite primary key \(order_id, product_sku\)/i);
  assert.match(where(r, "refused", "event_log")[0]!.message, /no primary key/i);
  assert.match(where(r, "unmapped", "products.meta")[0]!.message, /jsonb/);
  assert.match(where(r, "unmapped", "products.tags")[0]!.message, /text\[\]/);
  assert.match(where(r, "unmapped", "products")[0]!.message, /trigger products_touch/i);
  assert.match(where(r, "unmapped", "categories.parent_id")[0]!.message, /own table/);
  assert.match(where(r, "unmapped", "shipments.order_id+carrier")[0]!.message, /unique over \(order_id, carrier\)/i);
  assert.match(where(r, "unmapped", "shipments")[0]!.message, /partial/);
  assert.match(where(r, "unmapped", "shipments.tracking_code")[0]!.message, /nullable/);
  assert.match(where(r, "unmapped", "line_totals.label")[0]!.message, /Generated column/);
  assert.match(where(r, "guess", "orders.approver_id").map((e) => e.message).join(" "), /SET NULL/);
  assert.match(where(r, "guess", "products.price")[0]!.message, /money/);
  assert.match(where(r, "guess", "shipments.cost_amount")[0]!.message, /money/);
  assert.match(where(r, "guess", "orders.placed_at").map((e) => e.message).join(" "), /now\(\)/);
  assert.equal(where(r, "info", "orders")[0]!.message.includes("orders_customer_idx"), true);
  // Held back until the generator reads them: listed, never dropped silently. The keys of Resource.id are in spec.json now.
  const held = r.report.filter((e) => e.level === "pending").map((e) => `${e.where} ${e.message.split(":")[0]}`);
  assert.deepEqual(held, ["Order.placedAt Field.format", "Shipment.shippedAt Field.format"]);
  assert.match(where(r, "mapped", "products.sku")[0]!.message, /Resource\.id \{"type":"text","column":"sku"\}/);
  assert.match(r.reportMd, /## Refused \(3\)/);
  assert.match(r.reportMd, /## Held back until the generator supports them/);
});

test("spec.json is today's schema; the extended spec keeps the held-back keys", async () => {
  const r = await adoptDdl(readFileSync(join(FIXTURES, "shop.pg.sql"), "utf8"));
  const json = JSON.stringify(r.spec);
  assert.ok(!json.includes("date-time"), "the date-time format is the one key still held back");
  assert.ok(json.includes('"column":"sku"'), "the key column's name is in spec.json (Resource.id)");
  const ext = r.extended as { resources: Record<string, any>[] };
  const by = (n: string) => ext.resources.find((x) => x.name === n)!;
  assert.deepEqual(by("Order").id, { type: "uuid" });
  assert.deepEqual(by("Product").id, { type: "text", column: "sku" });
  assert.deepEqual(by("Customer").id, { type: "integer" });
  assert.equal(by("Product").fields.find((f: any) => f.name === "price").exclusiveMin, 0, "a strict bound is in spec.json now");
  assert.equal(by("Customer").fields.find((f: any) => f.name === "email").maxLength, 255, "so is a length");
  assert.equal(by("Order").fields.find((f: any) => f.name === "placedAt").format, "date-time");
});

test("foreign keys: onDelete, nullable, self, composite and non-key targets", async () => {
  const r = await adoptDdl(`
    CREATE TABLE parents (id text PRIMARY KEY, code text UNIQUE NOT NULL);
    CREATE TABLE kids (
      id text PRIMARY KEY,
      a_id text NOT NULL REFERENCES parents (id) ON DELETE CASCADE,
      b_id text NOT NULL REFERENCES parents (id) ON DELETE RESTRICT,
      c_id text NOT NULL REFERENCES parents (id),
      d_id text REFERENCES parents (id) ON DELETE SET DEFAULT,
      by_code text REFERENCES parents (code),
      created_at timestamptz NOT NULL DEFAULT now()
    );`);
  const kids = r.spec.resources.find((x) => x.name === "Kid")!;
  assert.deepEqual(kids.refs, [
    { resource: "Parent", field: "aId", onDelete: "cascade" },
    { resource: "Parent", field: "bId", onDelete: "restrict" },
    { resource: "Parent", field: "cId", onDelete: "restrict" },
    { resource: "Parent", field: "dId", onDelete: "restrict" },
  ]);
  assert.deepEqual(kids.fields.map((f) => f.name), ["byCode"]);
  assert.match(where(r, "unmapped", "kids.by_code")[0]!.message, /not its primary key/);
  assert.match(where(r, "guess", "kids.d_id").map((e) => e.message).join(" "), /nullable/);
  assert.equal(where(r, "guess", "kids").length, 0, "created_at is present, so there is nothing to warn about");
  assert.deepEqual(r.errors, []);
});

test("CHECK constraints: bounds, exclusive bounds, value lists, and the ones that cannot be read", async () => {
  const r = await adoptDdl(`
    CREATE TABLE gauges (
      id text PRIMARY KEY,
      n integer NOT NULL CHECK (n > 0 AND n < 10),
      f double precision CHECK (f > 0.5),
      kind text NOT NULL CHECK (kind IN ('a', 'b')),
      tag varchar(8) CHECK (length(tag) >= 2),
      lo integer, hi integer,
      CONSTRAINT lo_hi CHECK (lo <= hi),
      CONSTRAINT even CHECK (n % 2 = 0)
    );`);
  const g = r.spec.resources[0]!;
  const f = (n: string) => g.fields.find((x) => x.name === n)!;
  assert.deepEqual([f("n").min, f("n").max], [1, 9], "exclusive bounds on an integer are exact inclusive ones");
  assert.equal(f("f").min, undefined, "an exclusive bound on a number is not min");
  assert.deepEqual(f("kind").values, ["a", "b"]);
  const ext = (r.extended as { resources: { fields: Record<string, unknown>[] }[] }).resources[0]!.fields;
  assert.equal(ext.find((x) => x.name === "f")!.exclusiveMin, 0.5);
  assert.equal(ext.find((x) => x.name === "tag")!.minLength, 2);
  assert.equal(ext.find((x) => x.name === "tag")!.maxLength, 8);
  const unread = where(r, "unmapped", "gauges").map((e) => e.message).join("\n");
  assert.match(unread, /CHECK lo_hi `\(lo <= hi\)`/);
  assert.match(unread, /CHECK even/);
});

test("a table whose name does not follow the generator's naming keeps its own name (Resource.table, Field.column)", async () => {
  const r = await adoptDdl(`CREATE TABLE "BlogPosts" (id text PRIMARY KEY, "postTitle" text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());`);
  const res = r.spec.resources[0]!;
  assert.equal(res.name, "BlogPost");
  assert.equal(res.path, "blog-posts");
  assert.deepEqual(res.fields.map((f) => f.name), ["postTitle"]);
  assert.equal(res.table, "BlogPosts");
  assert.equal(res.fields[0]!.column, "postTitle");
  assert.deepEqual(r.errors, [], "the names are valid spec keys");
  assert.equal(r.report.filter((e) => e.level === "pending").length, 0);
});

test("domains and enum types are read; tool tables are left out; other schemas are separate", async () => {
  const r = await adoptDdl(`
    CREATE DOMAIN percent AS integer CHECK (VALUE BETWEEN 0 AND 100);
    CREATE TABLE tasks (id text PRIMARY KEY, done percent NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE alembic_version (version_num varchar(32) PRIMARY KEY);
    CREATE TABLE codegen_webhook_outbox (id text PRIMARY KEY);
    CREATE SCHEMA other;
    CREATE TABLE other.secrets (id text PRIMARY KEY);`);
  assert.deepEqual(r.spec.resources.map((x) => x.name), ["Task"]);
  assert.equal(r.spec.resources[0]!.fields[0]!.type, "integer");
  assert.match(where(r, "guess", "tasks.done")[0]!.message, /Domain percent/);
  assert.match(where(r, "info", "alembic_version")[0]!.message, /Alembic/);
  assert.match(where(r, "info", "codegen_webhook_outbox")[0]!.message, /outbox/);
  const other = await adoptDdl(`CREATE SCHEMA other; CREATE TABLE other.secrets (id text PRIMARY KEY, v text NOT NULL); CREATE TABLE public.x (id text PRIMARY KEY);`, "other");
  assert.deepEqual(other.spec.resources.map((x) => x.name), ["Secret"]);
});

test("an empty database is a refusal, not an empty spec", async () => {
  const r = await adoptDdl(`CREATE VIEW v AS SELECT 1 AS a;`);
  assert.equal(r.spec.resources.length, 0);
  assert.match(r.errors[0]!, /Nothing could be adopted/);
});

test("the shop spec renders: the generator takes the adopted spec as a build input", async () => {
  const r = await adoptDdl(readFileSync(join(FIXTURES, "shop.pg.sql"), "utf8"));
  const files = renderBackend(buildApiModel(r.spec));
  assert.ok(files.has("src/db/order-schema.ts"));
  assert.ok(files.has("src/db/line-total-schema.ts"));
});
