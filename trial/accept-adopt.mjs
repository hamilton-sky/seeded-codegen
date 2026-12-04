// Adopt in one command: an existing database and an OpenAPI file become specs that build.
// usage: node trial/accept-adopt.mjs   (after npm run build; npm run accept:adopt does both)
//   Needs the network for `npm install` in the built apps (no credentials).
// In out/accept-adopt/ (removed first):
//   1. A SQLite file made here (two tables, a foreign key, a unique, a check) is adopted with dist/adopt/cli.js, then the
//      adopted spec is built with dist/backend/build.js: install, drizzle-kit, strict tsc and the generated tests.
//   2. src/adopt/fixtures/petstore30.yaml (OpenAPI 3.0) is adopted and built the same way.
//   3. src/adopt/fixtures/library31.json (OpenAPI 3.1) likewise.
// Last line: "accept:adopt: ok — ..." (exit 0) or "accept:adopt: FAILED — <why>" (exit 1).
import { spawnSync } from "node:child_process";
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
console.log(`accept:adopt: ok — sqlite (${a} resources), petstore 3.0 (${b}), library 3.1 (${c}) adopted and built`);
