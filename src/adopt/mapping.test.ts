// The mapping tables, one row each: database types, defaults, names, verbs.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { parseDefault } from "./db/common";
import { mapPgType } from "./db/postgres";
import { mapSqliteType } from "./db/sqlite";
import { camel, fieldName, kebabPath, resourceName, singular } from "./names";
import { stateForVerb } from "./openapi";

test("Postgres types", () => {
  const rows: [string, string, string, unknown][] = [
    // typname, format_type, typtype, expected type
    ["text", "text", "b", "string"],
    ["varchar", "character varying(40)", "b", "string"],
    ["varchar", "character varying", "b", "string"],
    ["bpchar", "character(3)", "b", "string"],
    ["citext", "citext", "b", "string"],
    ["int2", "smallint", "b", "integer"],
    ["int4", "integer", "b", "integer"],
    ["int8", "bigint", "b", "integer"],
    ["numeric", "numeric(10,2)", "b", "number"],
    ["numeric", "numeric", "b", "number"],
    ["numeric", "numeric(10,0)", "b", "integer"],
    ["float4", "real", "b", "number"],
    ["float8", "double precision", "b", "number"],
    ["money", "money", "b", "number"],
    ["bool", "boolean", "b", "boolean"],
    ["date", "date", "b", "date"],
    ["timestamptz", "timestamp with time zone", "b", "datetime"],
    ["timestamp", "timestamp without time zone", "b", "datetime"],
    ["uuid", "uuid", "b", "uuid"],
    ["time", "time without time zone", "b", "string"],
    ["interval", "interval", "b", "string"],
    ["jsonb", "jsonb", "b", "other"],
    ["json", "json", "b", "other"],
    ["bytea", "bytea", "b", "other"],
    ["_text", "text[]", "b", "other"],
    ["_int4", "integer[]", "b", "other"],
    ["tsvector", "tsvector", "b", "other"],
    ["geometry", "geometry", "b", "other"],
    ["order_status", "order_status", "e", "string"],
  ];
  for (const [typname, fmt, typtype, want] of rows) assert.equal(mapPgType(typname, fmt, typtype, ["a"]).type, want, `${typname} ${fmt}`);
  assert.equal(mapPgType("varchar", "character varying(40)", "b").maxLength, 40);
  assert.equal(mapPgType("bpchar", "character(3)", "b").maxLength, 3);
  assert.equal(mapPgType("numeric", "numeric(10,2)", "b").scale, 2);
  assert.deepEqual(mapPgType("order_status", "order_status", "e", ["a", "b"]).values, ["a", "b"]);
  assert.equal(mapPgType("numeric", "numeric(10,0)", "b").notes[0]?.level, "guess");
});

test("SQLite declared types", () => {
  const rows: [string, unknown][] = [
    ["TEXT", "string"],
    ["VARCHAR(40)", "string"],
    ["NVARCHAR(10)", "string"],
    ["CLOB", "string"],
    ["INTEGER", "integer"],
    ["INT", "integer"],
    ["BIGINT", "integer"],
    ["TINYINT", "integer"],
    ["REAL", "number"],
    ["DOUBLE PRECISION", "number"],
    ["FLOAT", "number"],
    ["NUMERIC(10,2)", "number"],
    ["DECIMAL(10,2)", "number"],
    ["NUMERIC(10,0)", "integer"],
    ["BOOLEAN", "boolean"],
    ["bool", "boolean"],
    ["DATE", "date"],
    ["DATETIME", "datetime"],
    ["TIMESTAMP", "datetime"],
    ["UUID", "uuid"],
    ["JSON", "other"],
    ["BLOB", "other"],
    ["", "other"],
  ];
  for (const [declared, want] of rows) assert.equal(mapSqliteType(declared).type, want, declared);
  assert.equal(mapSqliteType("VARCHAR(40)").maxLength, 40);
});

test("defaults: literals become values, expressions stay expressions", () => {
  const rows: [string, "string" | "integer" | "number" | "boolean", { value?: unknown; expr?: string }][] = [
    ["'draft'::text", "string", { value: "draft" }],
    ["'it''s'::character varying", "string", { value: "it's" }],
    ["'draft'", "string", { value: "draft" }],
    ["0", "integer", { value: 0 }],
    ["(0)::numeric", "number", { value: 0 }],
    ["'3'::integer", "integer", { value: 3 }],
    ["-1", "integer", { value: -1 }],
    ["1.5", "number", { value: 1.5 }],
    ["false", "boolean", { value: false }],
    ["true", "boolean", { value: true }],
    ["'t'::boolean", "boolean", { value: true }],
    ["1", "boolean", { value: true }],
    ["0", "boolean", { value: false }],
    ["'2020-01-01'::date", "string", { value: "2020-01-01" }],
    ["NULL::text", "string", {}],
    ["now()", "string", { expr: "now()" }],
    ["CURRENT_TIMESTAMP", "string", { expr: "CURRENT_TIMESTAMP" }],
    ["gen_random_uuid()", "string", { expr: "gen_random_uuid()" }],
    ["(datetime('now'))", "string", { expr: "(datetime('now'))" }],
    ["'abc'", "integer", { expr: "'abc'" }],
  ];
  for (const [expr, kind, want] of rows) assert.deepEqual(parseDefault(expr, kind), want, expr);
});

test("table and column names", () => {
  const rows: [string, string][] = [
    ["orders", "Order"],
    ["order_lines", "OrderLine"],
    ["policies", "Policy"],
    ["categories", "Category"],
    ["addresses", "Address"],
    ["status", "Status"],
    ["statuses", "Status"],
    ["boxes", "Box"],
    ["people", "Person"],
    ["data", "Data"],
    ["User", "User"],
    ["blog_posts", "BlogPost"],
    ["BlogPosts", "BlogPost"],
    ["claim_items", "ClaimItem"],
  ];
  for (const [table, want] of rows) assert.equal(resourceName(table), want, table);
  assert.equal(singular("series"), "series");
  assert.equal(kebabPath("order_lines"), "order-lines");
  assert.equal(kebabPath("BlogPosts"), "blog-posts");
  assert.equal(fieldName("author_id"), "authorId");
  assert.equal(fieldName("firstName"), "firstName");
  assert.equal(fieldName("ISBN"), "isbn");
  assert.equal(camel("unit_price"), "unitPrice");
  assert.equal(camel("2fa_code"), "f2faCode");
});

test("a verb names the state it moves to", () => {
  const states = ["draft", "pending", "paid", "shipped", "cancelled", "done", "in-progress", "closed", "approved", "on_hold"];
  const rows: [string, string | undefined][] = [
    ["pay", "paid"],
    ["ship", "shipped"],
    ["cancel", "cancelled"],
    ["complete", "done"],
    ["start", "in-progress"],
    ["close", "closed"],
    ["approve", "approved"],
    ["hold", "on_hold"],
    ["archive", undefined],
    ["escalate", undefined],
  ];
  for (const [verb, want] of rows) assert.equal(stateForVerb(verb, states), want, verb);
  assert.equal(stateForVerb("cancel", ["open", "canceled"]), "canceled");
});
