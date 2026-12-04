// Existing databases (docs/adopt.md): Resource.table, Field.column, Ref.column and Resource.id in both backends' schemas.
// targets/legacy-shop is the spec: an integer key in `customer_id`, a uuid key in `order_uuid`, a text key in `sku`, a table
// called Orders, and columns that are not the fields' names in snake case.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel } from "../model/api-model";
import { validateHouseSpec, type ApiSpec } from "../http/spec";
import { renderBackend } from "./render";
import { renderPythonBackend } from "./python/render";

const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "targets", "legacy-shop", "spec.json"), "utf8")) as ApiSpec;
const model = buildApiModel(spec);
const ts = renderBackend(model);
const py = renderPythonBackend(model, {});
const file = (files: Map<string, string>, path: string): string => {
  const text = files.get(path);
  assert.ok(text !== undefined, `${path} is rendered`);
  return text;
};

test("the spec is valid", () => assert.deepEqual(validateHouseSpec(spec), []));

test("drizzle: the table, the key and every column have the database's names; the property is the field's", () => {
  const customer = file(ts, "src/db/customer-schema.ts");
  assert.match(customer, /pgTable\(\s*"tbl_customers"/);
  assert.match(customer, /id: intId\("customer_id"\)/, "an integer key: the property is still id");
  assert.match(customer, /email: text\("EMAIL_ADDR"\)\.notNull\(\)\.unique\(\)/);
  assert.match(customer, /import \{ intId, createdAt \} from "\.\/columns\.ts";/);
  assert.match(customer, /check\("tbl_customers_age_min", sql`\$\{t\.age\} >= 18`\)/, "a check is named by the table and the column");
  const order = file(ts, "src/db/order-schema.ts");
  assert.match(order, /pgTable\(\s*"Orders"/);
  assert.match(order, /id: uuidId\("order_uuid"\)/);
  assert.match(order, /postTitle: text\("ttl"\)/);
  assert.match(order, /customerId: intRef\("cust_id"\)\.notNull\(\)\.references\(\(\) => customers\.id/, "a ref has its parent's id type and its own column");
  assert.match(order, /total: .*generatedAlwaysAs\(sql`\("qty" \* "price"\)`\)|generatedAlwaysAs\(sql`\(\("qty" \* "price"\)\)`\)/, "a formula names the columns");
  assert.match(order, /import \{ [^}]*intRef[^}]*\} from "\.\/columns\.ts";/);
  const product = file(ts, "src/db/product-schema.ts");
  assert.match(product, /id: id\("sku"\)/, "a text key in another column");
  assert.match(product, /pgTable\(\s*"products"/, "a resource without `table` keeps the path's");
  assert.match(order, /uuid\b/, "the uuid builder is imported from pg-core");
});

test("drizzle: a link table's columns have the keys' types, and its name follows the tables'", () => {
  const order = file(ts, "src/db/order-schema.ts");
  assert.match(order, /pgTable\(\s*"Orders_products"/);
  assert.match(order, /text\("_product_id"\)/);
  assert.match(order, /uuid\("_order_id"\)/);
});

test("the router answers a key of the wrong shape with a 404 before any query runs", () => {
  assert.match(file(ts, "src/server/customer-router.ts"), /idParam\("Customer", "integer"\)/);
  assert.match(file(ts, "src/server/order-router.ts"), /idParam\("Order", "uuid"\)/);
  assert.match(file(ts, "src/server/product-router.ts"), /idParam\("Product"\)/, "text is the default: no second argument");
});

test("the database's own messages are keyed by the real table and column", () => {
  const messages = file(ts, "src/db/messages.ts");
  assert.match(messages, /"unique:tbl_customers\.EMAIL_ADDR"/);
  assert.match(messages, /"fk:Orders\.cust_id"/);
  assert.match(messages, /"check:tbl_customers_age_min"/);
});

test("the generated tests empty the real tables", () => {
  const text = [...ts.entries()].filter(([p]) => p.startsWith("test/")).map(([, t]) => t).join("\n");
  assert.match(text, /TRUNCATE \\"tbl_customers\\", \\"Orders\\", \\"products\\"|TRUNCATE "tbl_customers", "Orders", "products"/);
});

test("SQLAlchemy: the table and columns are the database's, the keys stay the field's snake case", () => {
  const customer = file(py, "server/tables/customer.py");
  assert.match(customer, /"tbl_customers",/);
  assert.match(customer, /_sa\.Column\("customer_id", _IntId\(\), key="id", primary_key=True\)/);
  assert.match(customer, /_sa\.Column\("EMAIL_ADDR", _sa\.Text\(\), nullable=False, unique=True, key="email"\)/);
  assert.match(customer, /from server\.tables import IntId as _IntId\nfrom server\.tables import metadata as _metadata\nfrom server\.tables import now as _now/, "no new_id: the database numbers the rows");
  const order = file(py, "server/tables/order.py");
  assert.match(order, /_sa\.Column\("order_uuid", _sa\.Text\(\), key="id", primary_key=True, default=_new_id\)/);
  assert.match(order, /_sa\.Column\("ttl", _sa\.Text\(\), nullable=True, key="post_title"\)|_sa\.Column\("ttl", _sa\.Text\(\), nullable=False, key="post_title"\)/);
  assert.match(order, /_sa\.Column\("cust_id", _IntId\(\), _sa\.ForeignKey\("tbl_customers\.id", ondelete="RESTRICT"\), nullable=False, key="customer_id"\)/);
  assert.match(order, /_sa\.Computed\("\(\\"qty\\" \* \\"price\\"\)", persisted=True\)|_sa\.Computed\("\(\("qty" \* "price"\)\)", persisted=True\)/);
  assert.match(order, /name="Orders_qty_min"/, "a CHECK is named by the real table");
  assert.match(order, /"Orders_products",/);
  assert.match(file(py, "server/tables/product.py"), /_sa\.Column\("sku", _sa\.Text\(\), key="id", primary_key=True, default=_new_id\)/);
});

test("the Python tables package defines IntId only when a key is an integer, and keys its messages by the real names", () => {
  const index = file(py, "server/tables/__init__.py");
  assert.match(index, /class IntId\(sa\.types\.TypeDecorator\[str\]\):/);
  assert.match(index, /"unique:tbl_customers\.EMAIL_ADDR"/);
  assert.match(index, /"fk:Orders\.cust_id"/);
  const plain = renderPythonBackend(buildApiModel({ resources: [{ name: "Note", path: "notes", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create", "list", "get"], filters: [], counters: [] }] } as ApiSpec), {});
  assert.ok(!file(plain, "server/tables/__init__.py").includes("IntId"));
  assert.ok(!file(plain, "server/tables/__init__.py").includes("import re"));
});

test("a spec without the keys renders as before: the key helpers are the text ones", () => {
  const plain = renderBackend(buildApiModel({ resources: [{ name: "Note", path: "notes", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create", "list", "get"], filters: [], counters: [] }] } as ApiSpec));
  const note = file(plain, "src/db/note-schema.ts");
  assert.match(note, /id: id\(\),/);
  assert.match(note, /import \{ id, createdAt \} from "\.\/columns\.ts";/);
  assert.match(note, /title: text\("title"\)\.notNull\(\)/);
});
