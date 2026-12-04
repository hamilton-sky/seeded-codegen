import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { backfillSql, historyHashes, historyProblems, renameInSnapshot, renameSql } from "./drizzle";

const col = (name: string, type = "text", extra: object = {}) => ({ name, type, primaryKey: false, notNull: true, ...extra });
/** The shape drizzle-kit 0.31.11 writes (docs/migrations-spike.md): authors with a unique and checks, posts with a foreign key and a generated column. */
const snapshot = () => ({
  id: "x",
  prevId: "y",
  version: "7",
  dialect: "postgresql",
  tables: {
    "public.authors": {
      name: "authors",
      schema: "",
      columns: { id: col("id"), full_name: col("full_name"), handle: col("handle"), age: col("age", "integer", { notNull: false }) },
      indexes: {},
      foreignKeys: {},
      compositePrimaryKeys: {},
      uniqueConstraints: { authors_handle_unique: { name: "authors_handle_unique", nullsNotDistinct: false, columns: ["handle"] } },
      policies: {},
      checkConstraints: {
        authors_age_min: { name: "authors_age_min", value: '"authors"."age" >= 0' },
        authors_age_max: { name: "authors_age_max", value: '"authors"."age" <= 150' },
      },
      isRLSEnabled: false,
    },
    "public.posts": {
      name: "posts",
      schema: "",
      columns: { id: col("id"), score: col("score", "integer"), author_id: col("author_id"), double: col("double", "integer", { notNull: false, generated: { as: '("score" * 2)', type: "stored" } }) },
      indexes: {},
      foreignKeys: {
        posts_author_id_authors_id_fk: { name: "posts_author_id_authors_id_fk", tableFrom: "posts", tableTo: "authors", columnsFrom: ["author_id"], columnsTo: ["id"], onDelete: "cascade", onUpdate: "no action" },
      },
      compositePrimaryKeys: {},
      uniqueConstraints: {},
      policies: {},
      checkConstraints: {},
      isRLSEnabled: false,
    },
  },
});

test("a column rename moves the column, its unique name and its check expression", () => {
  const { snapshot: s, constraintSql } = renameInSnapshot(snapshot(), [], [{ table: "authors", from: "handle", to: "nick", resource: "Author", field: "nick" }, { table: "authors", from: "age", to: "years", resource: "Author", field: "years" }]);
  const t = (s.tables as any)["public.authors"];
  assert.deepEqual(Object.keys(t.columns), ["id", "full_name", "nick", "years"]);
  assert.equal(t.columns.nick.name, "nick");
  assert.deepEqual(t.uniqueConstraints, { authors_nick_unique: { name: "authors_nick_unique", nullsNotDistinct: false, columns: ["nick"] } });
  assert.deepEqual(Object.keys(t.checkConstraints), ["authors_years_min", "authors_years_max"]);
  assert.equal(t.checkConstraints.authors_years_min.value, '"authors"."years" >= 0');
  assert.deepEqual(constraintSql, [
    'ALTER TABLE "authors" RENAME CONSTRAINT "authors_handle_unique" TO "authors_nick_unique";',
    'ALTER TABLE "authors" RENAME CONSTRAINT "authors_age_min" TO "authors_years_min";',
    'ALTER TABLE "authors" RENAME CONSTRAINT "authors_age_max" TO "authors_years_max";',
  ]);
});

test("a table rename follows into the foreign key that points at it, and a renamed referenced column too", () => {
  const { snapshot: s, constraintSql } = renameInSnapshot(snapshot(), [{ from: "authors", to: "people", resource: "Person" }], []);
  assert.deepEqual(Object.keys(s.tables), ["public.people", "public.posts"]);
  const fk = (s.tables as any)["public.posts"].foreignKeys;
  assert.deepEqual(Object.keys(fk), ["posts_author_id_people_id_fk"]);
  assert.equal(fk.posts_author_id_people_id_fk.tableTo, "people");
  const people = (s.tables as any)["public.people"];
  assert.equal(people.name, "people");
  assert.deepEqual(Object.keys(people.uniqueConstraints), ["people_handle_unique"]);
  assert.deepEqual(Object.keys(people.checkConstraints), ["people_age_min", "people_age_max"]);
  assert.equal(people.checkConstraints.people_age_min.value, '"people"."age" >= 0');
  assert.ok(constraintSql.includes('ALTER TABLE "posts" RENAME CONSTRAINT "posts_author_id_authors_id_fk" TO "posts_author_id_people_id_fk";'));
  assert.ok(constraintSql.includes('ALTER TABLE "people" RENAME CONSTRAINT "authors_handle_unique" TO "people_handle_unique";'));
});

test("a renamed column in a generated expression is followed", () => {
  const { snapshot: s } = renameInSnapshot(snapshot(), [], [{ table: "posts", from: "score", to: "points", resource: "Post", field: "points" }]);
  const t = (s.tables as any)["public.posts"];
  assert.equal(t.columns.double.generated.as, '("points" * 2)');
  assert.deepEqual(Object.keys(t.columns), ["id", "points", "author_id", "double"]);
});

test("a rename touches nothing else", () => {
  const { snapshot: s, constraintSql } = renameInSnapshot(snapshot(), [], []);
  assert.deepEqual(s, snapshot());
  assert.deepEqual(constraintSql, []);
});

test("renameSql: tables, then columns, then constraints, one statement per breakpoint", () => {
  assert.equal(
    renameSql([{ from: "a", to: "b", resource: "B" }], [{ table: "b", from: "x", to: "y", resource: "B", field: "y" }], ['ALTER TABLE "b" RENAME CONSTRAINT "c" TO "d";']),
    'ALTER TABLE "a" RENAME TO "b";\n--> statement-breakpoint\nALTER TABLE "b" RENAME COLUMN "x" TO "y";\n--> statement-breakpoint\nALTER TABLE "b" RENAME CONSTRAINT "c" TO "d";\n',
  );
});

test("backfillSql casts and skips rows with nothing to copy", () => {
  assert.equal(
    backfillSql([{ table: "tickets", column: "score", from: "points", sqlType: "double precision", resource: "Ticket", field: "score" }]),
    'UPDATE "tickets" SET "score" = CAST("points" AS double precision) WHERE "points" IS NOT NULL;\n',
  );
});

function app(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "migrate-history-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), t);
  }
  return dir;
}

test("history: only sql and json files of drizzle/ count, and a new file is not a problem", () => {
  const dir = app({ "drizzle/0000_a.sql": "CREATE TABLE t ();", "drizzle/meta/0000_snapshot.json": "{}", "drizzle/meta/_journal.json": "{}", "src/x.ts": "" });
  const recorded = historyHashes(dir);
  assert.deepEqual(Object.keys(recorded), ["drizzle/0000_a.sql", "drizzle/meta/0000_snapshot.json", "drizzle/meta/_journal.json"]);
  assert.deepEqual(historyProblems(dir, recorded), []);
  writeFileSync(join(dir, "drizzle/0001_b.sql"), "ALTER TABLE t;");
  writeFileSync(join(dir, "drizzle/meta/_journal.json"), '{"entries":[1]}');
  assert.deepEqual(historyProblems(dir, recorded), []);
});

test("history: an edited and a deleted migration are problems", () => {
  const dir = app({ "drizzle/0000_a.sql": "one", "drizzle/0001_b.sql": "two" });
  const recorded = historyHashes(dir);
  writeFileSync(join(dir, "drizzle/0000_a.sql"), "changed");
  rmSync(join(dir, "drizzle/0001_b.sql"));
  const problems = historyProblems(dir, recorded);
  assert.equal(problems.length, 2);
  assert.match(problems[0]!, /^- drizzle\/0000_a.sql is part of the migration history and was edited/);
  assert.match(problems[1]!, /^- drizzle\/0001_b.sql is part of the migration history and is missing/);
});
