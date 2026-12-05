import { test } from "node:test";
import { strict as assert } from "node:assert";
import { checkBody, readCheck } from "./check-parse";

const read = (t: string) => readCheck(t);

test("Postgres pg_get_constraintdef forms: bounds", () => {
  const cases: [string, unknown[]][] = [
    ["CHECK ((quantity >= 0))", [{ column: "quantity", kind: "min", value: 0 }]],
    ['CHECK (("items"."quantity" >= 0))', [{ column: "quantity", kind: "min", value: 0 }]],
    ["CHECK ((price > (0)::numeric))", [{ column: "price", kind: "exclusiveMin", value: 0 }]],
    ["CHECK ((price <= 99.5))", [{ column: "price", kind: "max", value: 99.5 }]],
    ["CHECK ((qty < 10))", [{ column: "qty", kind: "exclusiveMax", value: 10 }]],
    ["CHECK ((0 <= qty))", [{ column: "qty", kind: "min", value: 0 }]],
    ["CHECK ((100 > qty))", [{ column: "qty", kind: "exclusiveMax", value: 100 }]],
    ["CHECK (((rating >= (0)::double precision) AND (rating <= (5)::double precision)))", [{ column: "rating", kind: "min", value: 0 }, { column: "rating", kind: "max", value: 5 }]],
    ["CHECK (((w >= 1) AND (w <= 50000)))", [{ column: "w", kind: "min", value: 1 }, { column: "w", kind: "max", value: 50000 }]],
    ["CHECK ((w >= '-5'::integer))", [{ column: "w", kind: "min", value: -5 }]],
    ["CHECK ((w >= -5))", [{ column: "w", kind: "min", value: -5 }]],
  ];
  for (const [text, want] of cases) {
    const r = read(text);
    assert.deepEqual(r.parsed, want, text);
    assert.deepEqual(r.leftovers, [], text);
  }
});

test("BETWEEN is a min and a max", () => {
  assert.deepEqual(read("CHECK (age BETWEEN 18 AND 120)").parsed, [{ column: "age", kind: "min", value: 18 }, { column: "age", kind: "max", value: 120 }]);
});

test("value lists: IN, = ANY (ARRAY[...]) with casts, and OR chains", () => {
  const want = [{ column: "status", kind: "values", value: ["a", "b"] }];
  for (const t of [
    "CHECK ((status = ANY (ARRAY['a'::text, 'b'::text])))",
    "CHECK (((status)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[])))",
    "CHECK (status IN ('a', 'b'))",
    "status in ('a','b')",
    "status = 'a' OR status = 'b'",
    "(status = 'a' OR status = 'b')",
    '"status" IN (\'a\', \'b\')',
  ]) assert.deepEqual(read(t).parsed, want, t);
  assert.deepEqual(read("CHECK (x IN ('it''s'))").parsed, [{ column: "x", kind: "values", value: ["it's"] }]);
});

test("string lengths", () => {
  assert.deepEqual(read("CHECK ((char_length(note) <= 500))").parsed, [{ column: "note", kind: "maxLength", value: 500 }]);
  assert.deepEqual(read("length(name) > 0").parsed, [{ column: "name", kind: "minLength", value: 1 }]);
  assert.deepEqual(read("length(name) >= 3").parsed, [{ column: "name", kind: "minLength", value: 3 }]);
  assert.deepEqual(read("length(name) < 11").parsed, [{ column: "name", kind: "maxLength", value: 10 }]);
});

test("SQLite spellings: quoted identifiers, backticks, brackets", () => {
  assert.deepEqual(read('"qty" >= 0').parsed, [{ column: "qty", kind: "min", value: 0 }]);
  assert.deepEqual(read("`qty` > 0").parsed, [{ column: "qty", kind: "exclusiveMin", value: 0 }]);
  assert.deepEqual(read("[qty] <= 9").parsed, [{ column: "qty", kind: "max", value: 9 }]);
});

test("what is not understood comes back as written, and the rest still parses", () => {
  const r = read("CHECK (((a >= 0) AND (b = c) AND (lower(name) = name)))");
  assert.deepEqual(r.parsed, [{ column: "a", kind: "min", value: 0 }]);
  assert.deepEqual(r.leftovers, ["(b = c)", "(lower(name) = name)"]);
  for (const t of ["CHECK ((a > b))", "CHECK ((a IN (1, 2)))", "CHECK ((a <> 0))", "CHECK ((a ~ '^x'))", "CHECK ((a || b = 'z'))", "CHECK ((a IS NOT NULL OR b > 1))", "CHECK ('unterminated"]) {
    const x = read(t);
    assert.equal(x.parsed.length, 0, t);
    assert.equal(x.leftovers.length, 1, t);
  }
  assert.deepEqual(read("CHECK ((end_date > start_date))").leftovers, ["(end_date > start_date)"]);
});

test("NOT VALID and NO INHERIT are dropped; a bare expression is accepted", () => {
  assert.equal(checkBody("CHECK ((a > 0)) NOT VALID"), "(a > 0)");
  assert.deepEqual(read("CHECK ((a > 0)) NO INHERIT").parsed, [{ column: "a", kind: "exclusiveMin", value: 0 }]);
  assert.deepEqual(read("a > 0").parsed, [{ column: "a", kind: "exclusiveMin", value: 0 }]);
});
