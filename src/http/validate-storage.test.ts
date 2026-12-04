import { test } from "node:test";
import { strict as assert } from "node:assert";
import Ajv from "ajv";
import { type ApiSpec, HOUSE_SPEC_JSON_SCHEMA, validateHouseSpec } from "./spec";
import { storageErrors } from "./validate-storage";

const OPS = ["create", "list", "get", "update", "delete"] as const;
const base = (r: Record<string, unknown> = {}, more: Record<string, unknown>[] = []): ApiSpec =>
  ({ resources: [{ name: "Order", path: "orders", fields: [{ name: "postTitle", type: "string" }], refs: [], operations: [...OPS], filters: [], counters: [], ...r }, ...more] }) as unknown as ApiSpec;
const other = (o: Record<string, unknown> = {}): Record<string, unknown> => ({ name: "Item", path: "items", fields: [{ name: "label", type: "string" }], refs: [], operations: [...OPS], filters: [], counters: [], ...o });

test("table, column and id are valid together, and the spec validates", () => {
  const spec = base({
    table: "Orders",
    id: { type: "uuid", column: "order_uuid" },
    fields: [{ name: "postTitle", type: "string", column: "ttl" }, { name: "qty", type: "integer" }],
    refs: [{ resource: "Item", field: "itemId", column: "ITEM", onDelete: "restrict" }],
  }, [other({ table: "tbl_items", id: { type: "integer" } })]);
  assert.deepEqual(validateHouseSpec(spec), []);
  const validate = new Ajv({ allowUnionTypes: true }).compile(HOUSE_SPEC_JSON_SCHEMA);
  assert.equal(validate(spec), true, JSON.stringify(validate.errors));
});

test("a name that cannot be written between double quotes is refused, in the schema too", () => {
  for (const bad of ["order items", "1orders", "a-b", "x".repeat(64), "", 'q"uote']) {
    const spec = base({ table: bad, fields: [{ name: "postTitle", type: "string", column: bad }], id: { type: "text", column: bad } });
    const errors = storageErrors(spec);
    assert.equal(errors.length, 3, JSON.stringify(bad) + " " + errors.join(" | "));
    assert.match(errors[0]!, /Order\.table .* is not a table name/);
    assert.match(errors.join("\n"), /Order\.postTitle\.column .* is not a column name/);
    assert.match(errors.join("\n"), /Order\.id\.column .* is not a column name/);
    assert.equal(new Ajv({ allowUnionTypes: true }).compile(HOUSE_SPEC_JSON_SCHEMA)(spec), false, "the JSON schema refuses it as well");
  }
});

test("id takes an object with a type text, uuid or integer and a column", () => {
  assert.match(storageErrors(base({ id: "uuid" }))[0]!, /Order\.id must be an object/);
  assert.match(storageErrors(base({ id: { type: "bigint" } }))[0]!, /Order\.id\.type must be one of text, uuid, integer/);
  assert.match(storageErrors(base({ id: {} }))[0]!, /Order\.id\.type must be one of/);
  assert.match(storageErrors(base({ id: { type: "text", extra: 1 } }))[0]!, /Order\.id\.extra is not a key of id/);
  assert.deepEqual(storageErrors(base({ id: { type: "integer" } })), []);
});

test("two resources cannot share a table (without case), and a resource cannot take a table the app uses itself", () => {
  const clash = storageErrors(base({ table: "stock" }, [other({ table: "STOCK" })]));
  assert.equal(clash.length, 1);
  assert.match(clash[0]!, /Item and Order are both stored in the table "STOCK"|Item and Order are both stored in the table "stock"/);
  const byPath = storageErrors(base({ table: "items" }, [other()]));
  assert.match(byPath[0]!, /both stored in the table "items"/, "the path's table counts too");
  for (const reserved of ["codegen_webhook_outbox", "auth_user", "codegen_audit_log"]) assert.match(storageErrors(base({ table: reserved }))[0]!, /one the generated app uses itself/, reserved);
});

test("a column cannot take a name the table already has: a generated one, the key, another field or a ref", () => {
  const e = (r: Record<string, unknown>): string[] => storageErrors(base(r));
  assert.match(e({ fields: [{ name: "postTitle", type: "string", column: "created_at" }] })[0]!, /Order\.postTitle would be the column "created_at", which is already the generated createdAt/);
  assert.match(e({ fields: [{ name: "postTitle", type: "string", column: "id" }] })[0]!, /which is already the generated id/);
  assert.match(e({ id: { type: "text", column: "sku" }, fields: [{ name: "postTitle", type: "string", column: "sku" }] })[0]!, /which is already the id column/);
  assert.match(e({ fields: [{ name: "a", type: "string" }, { name: "b", type: "string", column: "a" }] })[0]!, /Order\.b would be the column "a", which is already the column of Order\.a/);
  assert.match(e({ fields: [{ name: "postTitle", type: "string" }, { name: "x", type: "string", column: "POST_TITLE" }] })[0]!, /already the column of Order\.postTitle/, "compared without case");
  assert.match(e({ archive: true, fields: [{ name: "x", type: "string", column: "archived_at" }] })[0]!, /the archive time/);
  // Two fields of one name are the field validators' business, not a column clash.
  assert.deepEqual(e({ fields: [{ name: "a", type: "string" }, { name: "a", type: "string" }] }), []);
});

test("a resource with none of the keys is checked as before: nothing", () => {
  assert.deepEqual(storageErrors(base()), []);
  assert.deepEqual(storageErrors({} as ApiSpec), []);
  assert.deepEqual(storageErrors({ resources: [null, "x", {}] } as unknown as ApiSpec), []);
});
