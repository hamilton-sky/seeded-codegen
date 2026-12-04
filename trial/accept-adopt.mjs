// Adopt in one command: an existing database and an OpenAPI file become specs that build.
// usage: node trial/accept-adopt.mjs   (after npm run build; npm run accept:adopt does both)
//   Needs the network for `npm install` in the built apps (no credentials).
// In out/accept-adopt/ (removed first):
//   1. A SQLite file made here (two tables, a foreign key, a unique, a check) is adopted with dist/adopt/cli.js, then the
//      adopted spec is built with dist/backend/build.js: install, drizzle-kit, strict tsc and the generated tests.
//   2. src/adopt/fixtures/petstore30.yaml (OpenAPI 3.0) is adopted and built the same way.
//   3. src/adopt/fixtures/library31.json (OpenAPI 3.1) likewise.
//   4. The round trip on a database that already holds rows: a PGlite folder with tables of its own naming (a serial key, a
//      uuid key, a text key called SKU, a table called Products, capitals in columns) is adopted, the adopted spec is built,
//      the build's migration is recorded as applied (`migrate baseline`, nothing is run), and the generated app is started on
//      that very folder: the rows that were there are in the API under the spec's names, a row written through the API is
//      in the ORIGINAL table, and adopting the folder again gives the same table, column and key names. A second app built
//      from the adopted spec on an empty folder makes tables a third adopt reads back with the same names.
// Last line: "accept:adopt: ok — ..." (exit 0) or "accept:adopt: FAILED — <why>" (exit 1).
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(repo, "out", "accept-adopt");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const fail = (why) => {
  console.log(`accept:adopt: FAILED — ${why}`);
  process.exit(1);
};
const run = (args, label) => {
  const r = spawnSync("node", args, { cwd: repo, encoding: "utf8", timeout: 20 * 60 * 1000 });
  if (r.status !== 0) fail(`${label} exited ${r.status}: ${(r.stdout + r.stderr).trim().split("\n").slice(-12).join(" | ")}`);
  return r.stdout;
};
const adoptAndBuild = (name, source, n) => {
  const dir = join(out, name);
  mkdirSync(dir, { recursive: true });
  const spec = join(dir, "spec.json");
  run([join(repo, "dist", "adopt", "cli.js"), ...source, "--out", spec], `adopt ${name}`);
  const resources = JSON.parse(readFileSync(spec, "utf8")).resources.length;
  if (resources < n) fail(`${name}: adopted ${resources} resource(s), expected at least ${n}`);
  run([join(repo, "dist", "backend", "build.js"), spec, join(dir, "app")], `build ${name}`);
  if (!existsSync(join(dir, "app", "package.json"))) fail(`${name}: the build wrote no app`);
  return resources;
};

const db = join(out, "shop.sqlite");
const d = new DatabaseSync(db);
d.exec(`
CREATE TABLE customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email VARCHAR(120) NOT NULL UNIQUE,
  name TEXT NOT NULL,
  age INTEGER CHECK (age >= 18 AND age < 120)
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'shipped')),
  note TEXT
);
INSERT INTO customers (email, name, age) VALUES ('a@example.com', 'Ada', 36);
INSERT INTO orders (customer_id, status) VALUES (1, 'open');
`);
d.close();

const a = adoptAndBuild("sqlite", ["--db", db], 2);
const b = adoptAndBuild("petstore", ["--openapi", join(repo, "src/adopt/fixtures/petstore30.yaml")], 1);
const c = adoptAndBuild("library", ["--openapi", join(repo, "src/adopt/fixtures/library31.json")], 1);
// ---- 4. the round trip on a database that already holds rows
const { PGlite } = createRequire(join(repo, "package.json"))("@electric-sql/pglite");
const sqlOn = async (dir, text) => {
  const pg = new PGlite(dir);
  try {
    return (await pg.query(text)).rows;
  } finally {
    await pg.close();
  }
};
const legacy = join(out, "legacy");
mkdirSync(legacy, { recursive: true });
const legacyData = join(legacy, "pgdata");
{
  const pg = new PGlite(legacyData);
  await pg.exec(`
    CREATE TABLE customers (
      customer_id serial PRIMARY KEY,
      "EMAIL_ADDR" varchar(120) NOT NULL UNIQUE,
      name text NOT NULL,
      age integer CHECK (age >= 18 AND age < 120),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE "Orders" (
      order_uuid uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "BUYER_NO" integer NOT NULL REFERENCES customers (customer_id),
      status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'shipped')),
      "Note" text,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE "Products" (
      "SKU" text PRIMARY KEY,
      title text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO customers ("EMAIL_ADDR", name, age) VALUES ('ada@example.com', 'Ada', 36), ('bob@example.com', 'Bob', NULL);
    INSERT INTO "Orders" ("BUYER_NO", status, "Note") VALUES (1, 'paid', 'first'), (1, 'open', NULL);
    INSERT INTO "Products" ("SKU", title) VALUES ('AB-1', 'Anvil');
  `);
  await pg.close();
}
const storageOf = (spec) =>
  spec.resources.map((r) => ({ name: r.name, path: r.path, table: r.table ?? null, id: r.id ?? null, fields: r.fields.map((f) => [f.name, f.column ?? null]), refs: r.refs.map((x) => [x.field, x.column ?? null]) }));
const legacySpec = join(legacy, "spec.json");
run([join(repo, "dist", "adopt", "cli.js"), "--db", legacyData, "--out", legacySpec], "adopt legacy");
if (existsSync(join(legacy, "spec.extended.json"))) fail("legacy: a key was held back, but table, column and id are spec keys now");
const adopted = JSON.parse(readFileSync(legacySpec, "utf8"));
const byName = Object.fromEntries(adopted.resources.map((r) => [r.name, r]));
if (byName.Customer?.id?.type !== "integer" || byName.Customer.id.column !== "customer_id") fail(`legacy: Customer.id is ${JSON.stringify(byName.Customer?.id)}`);
if (byName.Order?.table !== "Orders" || byName.Order.id?.type !== "uuid" || byName.Order.id.column !== "order_uuid") fail(`legacy: Order is ${JSON.stringify({ table: byName.Order?.table, id: byName.Order?.id })}`);
if (byName.Product?.table !== "Products" || byName.Product.id?.type !== "text" || byName.Product.id.column !== "SKU") fail(`legacy: Product is ${JSON.stringify({ table: byName.Product?.table, id: byName.Product?.id })}`);
if (!byName.Customer.fields.some((f) => f.name === "emailAddr" && f.column === "EMAIL_ADDR")) fail("legacy: Customer.emailAddr has no column key");
const appDir = join(legacy, "app");
run([join(repo, "dist", "backend", "build.js"), legacySpec, appDir], "build legacy");
run([join(repo, "dist", "migrate", "cli.js"), "baseline", appDir, "--data-dir", legacyData], "migrate baseline legacy");

const freePort = () => new Promise((resolve) => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => resolve(p)); }); });
async function startOn(dir, data) {
  const port = await freePort();
  const child = spawn(process.execPath, ["src/server/main.ts"], { cwd: dir, env: { ...process.env, PORT: String(port), PGLITE_DATA_DIR: data }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const until = Date.now() + 120_000;
  while (!log.includes("listening")) {
    if (child.exitCode !== null || Date.now() > until) fail(`the app did not start on ${data}:\n${log}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  return { base: `http://127.0.0.1:${port}`, stop: () => new Promise((r) => (child.exitCode !== null ? r() : (child.once("exit", r), child.kill("SIGTERM")))) };
}
const call = async (app, method, path, body) => {
  const r = await fetch(app.base + path, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
};
const expect = (cond, why) => cond || fail(`legacy: ${why}`);

let app = await startOn(appDir, legacyData);
{
  const customers = (await call(app, "GET", "/customers")).body;
  expect(customers.length === 2, `GET /customers gave ${JSON.stringify(customers)}`);
  const ada = customers.find((c) => c.emailAddr === "ada@example.com");
  expect(ada && ada.id === "1" && ada.name === "Ada" && ada.age === 36, `Ada is ${JSON.stringify(ada)}: the key of a serial column is the string "1"`);
  expect((await call(app, "GET", "/customers/1")).body.emailAddr === "ada@example.com", "GET /customers/1 does not find Ada");
  expect((await call(app, "GET", "/customers/nope")).status === 404, "an id that is not a number is a 404");
  const orders = (await call(app, "GET", "/orders")).body;
  expect(orders.length === 2 && orders.every((o) => /^[0-9a-f-]{36}$/.test(o.id) && o.buyerNo === "1"), `orders are ${JSON.stringify(orders)}`);
  const paid = orders.find((o) => o.status === "paid");
  expect(paid && paid.note === "first", `the paid order is ${JSON.stringify(paid)}`);
  expect((await call(app, "GET", "/products/AB-1")).body.title === "Anvil", "the product with the text key AB-1 is not found by it");
  expect((await call(app, "GET", `/customers/1/orders`)).status !== 500, "a nested list on the integer key");
  // Writes land in the original tables, under the original names.
  const made = await call(app, "POST", "/customers", { emailAddr: "cy@example.com", name: "Cy", age: 41 });
  expect(made.status === 201 && made.body.id === "3", `a new customer is ${JSON.stringify(made)}: the serial column numbers it`);
  const placed = await call(app, "POST", "/orders", { buyerNo: "3", status: "open", note: "from the API" });
  expect(placed.status === 201 && placed.body.buyerNo === "3", `a new order is ${JSON.stringify(placed)}`);
  expect((await call(app, "PATCH", `/orders/${paid.id}`, { status: "shipped" })).body.status === "shipped", "an order is not updated");
  expect((await call(app, "POST", "/customers", { emailAddr: "ada@example.com", name: "Twin" })).status === 409, "the unique on EMAIL_ADDR does not hold");
  expect((await call(app, "POST", "/orders", { buyerNo: "999", status: "open" })).status === 400, "the foreign key on BUYER_NO does not hold");
  expect((await call(app, "DELETE", "/customers/1")).status === 409, "a customer with orders was deleted");
}
await app.stop();
{
  const rows = await sqlOn(legacyData, `SELECT customer_id, "EMAIL_ADDR", name, age FROM customers ORDER BY customer_id`);
  expect(rows.length === 3 && rows[2].EMAIL_ADDR === "cy@example.com" && rows[2].customer_id === 3, `the original customers table holds ${JSON.stringify(rows)}`);
  const orders = await sqlOn(legacyData, `SELECT status, "Note", "BUYER_NO" FROM "Orders" ORDER BY created_at, "Note"`);
  expect(orders.some((o) => o.Note === "from the API" && o.BUYER_NO === 3) && orders.some((o) => o.status === "shipped"), `the original Orders table holds ${JSON.stringify(orders)}`);
  const tables = (await sqlOn(legacyData, `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`)).map((t) => t.table_name);
  expect(JSON.stringify(tables) === JSON.stringify(["Orders", "Products", "customers"]), `the app made tables of its own: ${tables.join(", ")}`);
}
// Adopting the folder again, after the app wrote to it, names the same tables, columns and keys.
const again = join(legacy, "again.json");
run([join(repo, "dist", "adopt", "cli.js"), "--db", legacyData, "--out", again], "adopt legacy again");
expect(JSON.stringify(storageOf(JSON.parse(readFileSync(again, "utf8")))) === JSON.stringify(storageOf(adopted)), "adopting after the app's writes names something else");

// A fresh app from the adopted spec makes tables with the same names: adopt them back.
const freshDir = join(legacy, "fresh");
const freshData = join(legacy, "fresh-pgdata");
run([join(repo, "dist", "backend", "build.js"), legacySpec, freshDir], "build fresh");
app = await startOn(freshDir, freshData);
expect((await call(app, "POST", "/customers", { emailAddr: "z@example.com", name: "Z" })).body.id === "1", "a fresh customer is not numbered 1");
await app.stop();
const back = join(legacy, "back.json");
run([join(repo, "dist", "adopt", "cli.js"), "--db", freshData, "--out", back], "adopt fresh");
expect(JSON.stringify(storageOf(JSON.parse(readFileSync(back, "utf8")))) === JSON.stringify(storageOf(adopted)), `the generated tables are named differently from the original's:\n${JSON.stringify(storageOf(JSON.parse(readFileSync(back, "utf8"))))}\n${JSON.stringify(storageOf(adopted))}`);


console.log(`accept:adopt: ok — sqlite (${a} resources), petstore 3.0 (${b}), library 3.1 (${c}) adopted and built; a database with rows, adopted, built and run: its rows are in the API, its tables take the writes, ${adopted.resources.length} resources keep their names`);
