import { test } from "node:test";
import { strict as assert } from "node:assert";
import { NOTHING_ALLOWED, scanSql, splitStatements } from "./sql-scan";
import type { AllowedStatements } from "./types";

const allowing = (a: Partial<AllowedStatements>): AllowedStatements => ({ ...NOTHING_ALLOWED, ...a });
const kinds = (sql: string, a?: AllowedStatements): string[] => scanSql(sql, a).map((f) => `${f.kind}:${f.table}${f.column ? `.${f.column}` : ""}`);

const FIXTURES: [string, string, string[]][] = [
  ["drop table", 'DROP TABLE "tickets" CASCADE;', ["drop-table:tickets"]],
  ["drop table if exists, schema qualified", 'DROP TABLE IF EXISTS "public"."tickets";', ["drop-table:tickets"]],
  ["drop table, lower case, bare", "drop table tickets;", ["drop-table:tickets"]],
  ["drop column", 'ALTER TABLE "tickets" DROP COLUMN "notes";', ["drop-column:tickets.notes"]],
  ["drop column if exists", 'ALTER TABLE "tickets" DROP COLUMN IF EXISTS "notes";', ["drop-column:tickets.notes"]],
  ["alter type, drizzle's spelling", 'ALTER TABLE "tickets" ALTER COLUMN "points" SET DATA TYPE text;', ["alter-type:tickets.points"]],
  ["alter type, short spelling", 'ALTER TABLE "tickets" ALTER COLUMN "points" TYPE text USING "points"::text;', ["alter-type:tickets.points"]],
  ["set not null", 'ALTER TABLE "tickets" ALTER COLUMN "due" SET NOT NULL;', ["set-not-null:tickets.due"]],
  ["add unique", 'ALTER TABLE "tickets" ADD CONSTRAINT "tickets_code_unique" UNIQUE("code");', ["add-unique:tickets.code"]],
  ["add composite unique", 'ALTER TABLE "tickets" ADD CONSTRAINT "u" UNIQUE("a","b");', ["add-unique:tickets.a, b"]],
  ["two statements split by the breakpoint", 'ALTER TABLE "t" DROP COLUMN "a";\n--> statement-breakpoint\nALTER TABLE "t" DROP COLUMN "b";', ["drop-column:t.a", "drop-column:t.b"]],
  ["two statements on one line", 'DROP TABLE "a"; DROP TABLE "b";', ["drop-table:a", "drop-table:b"]],
  ["two actions in one ALTER", 'ALTER TABLE "t" DROP COLUMN "a", DROP COLUMN "b";', ["drop-column:t.a", "drop-column:t.b"]],
  ["a quoted name with a space and a semicolon", 'ALTER TABLE "my t" DROP COLUMN "a;b";', ["drop-column:my t.a;b"]],
  // clean
  ["rename column", 'ALTER TABLE "tickets" RENAME COLUMN "a" TO "b";', []],
  ["rename table", 'ALTER TABLE "tickets" RENAME TO "issues";', []],
  ["create table with an inline unique", 'CREATE TABLE "t" (\n"id" text PRIMARY KEY NOT NULL,\n"code" text NOT NULL,\nCONSTRAINT "t_code_unique" UNIQUE("code")\n);', []],
  ["add column not null", 'ALTER TABLE "t" ADD COLUMN "x" text NOT NULL;', []],
  ["add column unique", 'ALTER TABLE "t" ADD COLUMN "x" text UNIQUE;', []],
  ["add check and foreign key", 'ALTER TABLE "t" ADD CONSTRAINT "t_x_min" CHECK ("t"."x" >= 0);\n--> statement-breakpoint\nALTER TABLE "t" ADD CONSTRAINT "fk" FOREIGN KEY ("a") REFERENCES "p"("id");', []],
  ["drop constraint", 'ALTER TABLE "t" DROP CONSTRAINT "t_x_min";', []],
  ["update backfill", 'UPDATE "t" SET "n" = CAST("o" AS integer) WHERE "o" IS NOT NULL;', []],
  ["a comment mentioning a drop", '-- DROP TABLE "t"\nALTER TABLE "t" RENAME COLUMN "a" TO "b";', []],
  ["a value mentioning a drop", `UPDATE "t" SET "n" = 'DROP TABLE "x"';`, []],
  ["drop index", 'DROP INDEX "t_idx";', []],
  ["empty", "", []],
];

for (const [name, sql, expected] of FIXTURES) test(`sql-scan: ${name}`, () => assert.deepEqual(kinds(sql), expected));

test("sql-scan: what the plan allowed passes, the rest does not", () => {
  const sql = 'ALTER TABLE "t" DROP COLUMN "a";\n--> statement-breakpoint\nALTER TABLE "t" DROP COLUMN "b";';
  assert.deepEqual(kinds(sql, allowing({ dropColumns: ["t.a"] })), ["drop-column:t.b"]);
  assert.deepEqual(kinds(sql, allowing({ dropColumns: ["t.a", "t.b"] })), []);
  assert.deepEqual(kinds('DROP TABLE "x";', allowing({ dropTables: ["x"] })), []);
  assert.deepEqual(kinds('ALTER TABLE "t" ALTER COLUMN "c" SET DATA TYPE text;', allowing({ alterTypes: ["t.c"] })), []);
  assert.deepEqual(kinds('ALTER TABLE "t" ALTER COLUMN "c" SET NOT NULL;', allowing({ setNotNull: ["t.c"] })), []);
  assert.deepEqual(kinds('ALTER TABLE "t" ADD CONSTRAINT "u" UNIQUE("c");', allowing({ addUnique: ["t.c"] })), []);
  assert.deepEqual(kinds('ALTER TABLE "t" ADD CONSTRAINT "u" UNIQUE("c","d");', allowing({ addUnique: ["t.c"] })), ["add-unique:t.c, d"]);
});

test("sql-scan: a table of one name does not allow a column of another", () => {
  assert.deepEqual(kinds('ALTER TABLE "u" DROP COLUMN "a";', allowing({ dropColumns: ["t.a"] })), ["drop-column:u.a"]);
});

test("sql-scan: findings carry the statement and a sentence", () => {
  const [f] = scanSql('ALTER TABLE "tickets" DROP COLUMN "notes";');
  assert.equal(f!.statement, 'ALTER TABLE "tickets" DROP COLUMN "notes"');
  assert.equal(f!.message, "drops column tickets.notes, which the migration plan did not allow");
});

test("splitStatements keeps a quoted semicolon and drops comments", () => {
  assert.deepEqual(splitStatements(`SELECT 'a;b'; -- tail\nSELECT 2;`), ["SELECT 'a;b'", "SELECT 2"]);
});
