import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { introspectSqliteDb, introspectSqliteFile, checkClauses } from "./db/sqlite";
import { adoptNorm } from "./emit";
import { validateHouseSpec } from "../http/spec";
import type { AdoptResult, ReportEntry } from "./types";

const where = (r: AdoptResult, level: ReportEntry["level"], at: string): ReportEntry[] => r.report.filter((e) => e.level === level && e.where === at);

const DDL = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email VARCHAR(120) NOT NULL UNIQUE,
  nickname TEXT,
  age INTEGER CHECK (age >= 13 AND age < 120),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin')),
  score REAL NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT 1,
  joined DATE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT nick_len CHECK (length(nickname) <= 30),
  CONSTRAINT age_even CHECK (age % 2 = 0)
);
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  author_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  editor_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT,
  price NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  blob_data BLOB,
  slug TEXT NOT NULL,
  note TEXT,
  doubled INTEGER GENERATED ALWAYS AS (price * 2) STORED
);
CREATE UNIQUE INDEX posts_slug ON posts (slug);
CREATE UNIQUE INDEX posts_note_open ON posts (note) WHERE note IS NOT NULL;
CREATE INDEX posts_title ON posts (title);
CREATE TABLE memberships (
  user_id INTEGER NOT NULL REFERENCES users (id),
  group_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, group_id)
);
CREATE TABLE "OrderItems" (id TEXT PRIMARY KEY, qty INTEGER NOT NULL);
CREATE TABLE heap (a TEXT, b TEXT);
CREATE VIEW recent_posts AS SELECT * FROM posts;
CREATE TRIGGER posts_touch AFTER UPDATE ON posts BEGIN SELECT 1; END;
CREATE TABLE _prisma_migrations (id TEXT PRIMARY KEY);
`;

function fixture(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(DDL);
  return db;
}

test("a SQLite database built in the test adopts to the expected spec", () => {
  const r = adoptNorm(introspectSqliteDb(fixture()));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(validateHouseSpec(r.spec), []);
  const OPS = ["create", "list", "get", "update", "delete"];
  const res = (o: Record<string, unknown>) => ({ operations: OPS, filters: [], counters: [], ...o });
  assert.deepEqual(r.spec.resources, [
    res({
      name: "OrderItem",
      path: "order-items",
      table: "OrderItems",
      fields: [{ name: "qty", type: "integer" }],
      refs: [],
    }),
    res({
      name: "Post",
      path: "posts",
      fields: [
        { name: "title", type: "string" },
        { name: "body", type: "string", optional: true },
        { name: "price", type: "number", min: 0, default: 0 },
        { name: "slug", type: "string", unique: true },
        { name: "note", type: "string", optional: true },
      ],
      refs: [
        { resource: "User", field: "authorId", onDelete: "cascade" },
        { resource: "User", field: "editorId", onDelete: "restrict" },
      ],
    }),
    res({
      name: "User",
      path: "users",
      id: { type: "integer" },
      fields: [
        { name: "email", type: "string", unique: true, maxLength: 120 },
        { name: "nickname", type: "string", optional: true, maxLength: 30 },
        { name: "age", type: "integer", min: 13, max: 119, optional: true },
        { name: "role", type: "string", values: ["member", "admin"], default: "member" },
        { name: "score", type: "number", default: 0 },
        { name: "active", type: "boolean", default: true },
        { name: "joined", type: "string", format: "date", optional: true },
      ],
      refs: [],
    }),
  ]);
});

test("the SQLite report says what was left out", () => {
  const r = adoptNorm(introspectSqliteDb(fixture()));
  assert.match(where(r, "refused", "recent_posts")[0]!.message, /view/i);
  assert.match(where(r, "refused", "memberships")[0]!.message, /composite primary key \(user_id, group_id\)/i);
  assert.match(where(r, "refused", "heap")[0]!.message, /no primary key/i);
  assert.match(where(r, "unmapped", "posts.blob_data")[0]!.message, /BLOB/);
  assert.match(where(r, "unmapped", "posts.doubled")[0]!.message, /Generated column/);
  assert.match(where(r, "unmapped", "posts")[0]!.message, /Trigger posts_touch|partial/);
  assert.ok(where(r, "unmapped", "posts").some((e) => /partial/.test(e.message)));
  assert.ok(where(r, "unmapped", "posts").some((e) => /Trigger posts_touch/.test(e.message)));
  assert.match(where(r, "unmapped", "users")[0]!.message, /CHECK age_even `age % 2 = 0`/);
  assert.ok(where(r, "info", "posts").some((e) => /posts_title/.test(e.message)));
  assert.match(where(r, "info", "_prisma_migrations")[0]!.message, /Prisma/);
  assert.match(where(r, "guess", "posts.editor_id").map((e) => e.message).join(" "), /SET NULL/);
  assert.match(where(r, "mapped", "users.id").map((e) => e.message).join(" "), /integer/i);
  // The integer key and the table name are in spec.json now (Resource.id, Resource.table); nothing is held back.
  assert.deepEqual(r.spec.resources.find((x) => x.name === "User")!.id, { type: "integer" });
  assert.equal(r.spec.resources.find((x) => x.name === "OrderItem")!.table, "OrderItems");
  assert.deepEqual(r.report.filter((e) => e.level === "pending"), []);
  assert.match(where(r, "mapped", "users.id")[0]!.message, /Resource\.id/);
  assert.equal(r.extended, r.spec);
});

test("a table or column whose name the generator cannot write into SQL is left out, and says why", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE "order items" (id TEXT PRIMARY KEY, qty INTEGER NOT NULL);
    CREATE TABLE "auth_user" (id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE tags (id TEXT PRIMARY KEY, "full name" TEXT, label TEXT NOT NULL);`);
  const r = adoptNorm(introspectSqliteDb(db));
  assert.deepEqual(r.errors, []);
  assert.match(where(r, "refused", "order items")[0]!.message, /not one the generator can write into SQL/);
  assert.match(where(r, "refused", "auth_user")[0]!.message, /generated app uses itself/);
  assert.match(where(r, "unmapped", "tags.full name")[0]!.message, /not adopted/);
  assert.deepEqual(r.spec.resources.map((x) => x.name), ["Tag"]);
});

test("a SQLite file is read read-only", () => {
  const dir = mkdtempSync(join(tmpdir(), "adopt-sqlite-"));
  try {
    const file = join(dir, "app.sqlite");
    const db = new DatabaseSync(file);
    db.exec(DDL);
    db.close();
    const norm = introspectSqliteFile(file);
    assert.equal(norm.tables.length, 5);
    assert.ok(norm.source.endsWith("app.sqlite"));
    assert.equal(adoptNorm(norm).spec.resources.length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CHECK clauses are found in a CREATE TABLE, strings and nesting respected", () => {
  const sql = `CREATE TABLE t (a INT CHECK (a > (1 + 1)), b TEXT CHECK (b <> 'CHECK (x)'), CONSTRAINT "named one" CHECK (a < 9), c TEXT DEFAULT 'check (nope)')`;
  assert.deepEqual(checkClauses(sql), [
    { name: undefined, text: "a > (1 + 1)" },
    { name: undefined, text: "b <> 'CHECK (x)'" },
    { name: "named one", text: "a < 9" },
  ]);
});
