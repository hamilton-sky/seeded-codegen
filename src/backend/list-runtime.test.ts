// backend-runtime/list-parse.ts: what a list's query string says, read without a database. The file is copied as is into
// every generated app; node strips its types, and it imports only HttpError from http.ts.
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { test } from "node:test";

type Parse = {
  parseBound(q: Record<string, unknown>, param: string, type: string, scale?: number): string | number | undefined;
  likePattern(word: string): string;
  searchWords(q: Record<string, unknown>): string[] | null;
  parseSort(q: Record<string, unknown>, allowed: string[]): { field: string; desc: boolean } | undefined;
  linkIds(body: unknown, field: string): string[] | undefined;
  textValues(q: Record<string, unknown>, param: string): string[] | null;
};
const parse = require(join(__dirname, "..", "..", "backend-runtime", "list-parse.ts")) as Parse;

const badRequest = (message: string, field: string) => (e: unknown): boolean => {
  const err = e as { status?: number; message?: string; field?: string };
  return err.status === 400 && err.message === message && err.field === field;
};

test("a range bound is read as its field's type and a bad one is a 400 that names the parameter", () => {
  assert.equal(parse.parseBound({ priceMin: "7.5" }, "priceMin", "number"), 7.5);
  assert.equal(parse.parseBound({ qtyMax: "12" }, "qtyMax", "integer"), 12);
  assert.equal(parse.parseBound({ dueMin: "2031-02-28" }, "dueMin", "date"), "2031-02-28");
  assert.equal(parse.parseBound({ atMin: "2031-01-31T09:30:00Z" }, "atMin", "datetime"), "2031-01-31T09:30:00Z");
  assert.equal(parse.parseBound({}, "priceMin", "number"), undefined);
  assert.equal(parse.parseBound({ priceMin: "" }, "priceMin", "number"), undefined);
  assert.throws(() => parse.parseBound({ priceMin: "abc" }, "priceMin", "number"), badRequest("priceMin must be a number", "priceMin"));
  assert.throws(() => parse.parseBound({ qtyMin: "2.5" }, "qtyMin", "integer"), badRequest("qtyMin must be a whole number", "qtyMin"));
  assert.throws(() => parse.parseBound({ dueMin: "2031-02-30" }, "dueMin", "date"), badRequest("dueMin must be a date written YYYY-MM-DD", "dueMin"));
  assert.throws(() => parse.parseBound({ dueMin: "tomorrow" }, "dueMin", "date"), badRequest("dueMin must be a date written YYYY-MM-DD", "dueMin"));
  assert.throws(() => parse.parseBound({ priceMin: ["1", "2"] }, "priceMin", "number"), badRequest("priceMin must be given once", "priceMin"));
});

test("a search word is a plain substring: %, _ and \\ are escaped", () => {
  assert.equal(parse.likePattern("hail"), "%hail%");
  assert.equal(parse.likePattern("50%"), "%50\\%%");
  assert.equal(parse.likePattern("a_b"), "%a\\_b%");
  assert.equal(parse.likePattern("C:\\tmp"), "%C:\\\\tmp%");
  assert.equal(parse.likePattern("%_\\"), "%\\%\\_\\\\%");
});

test("?q= is split into at most 8 words; blank or missing is no search; NUL matches nothing", () => {
  assert.deepEqual(parse.searchWords({ q: "  hail   roof " }), ["hail", "roof"]);
  assert.deepEqual(parse.searchWords({ q: "a b c d e f g h i j" }), ["a", "b", "c", "d", "e", "f", "g", "h"]);
  assert.deepEqual(parse.searchWords({ q: "   " }), []);
  assert.deepEqual(parse.searchWords({}), []);
  assert.deepEqual(parse.searchWords({ q: ["first", "second"] }), ["first"]);
  assert.equal(parse.searchWords({ q: "a\0b" }), null);
  assert.deepEqual(parse.searchWords({ constructor: "x" }), []);
});

test("?sort= names a field of the allowed ones, with - for descending; any other is a 400", () => {
  assert.deepEqual(parse.parseSort({ sort: "-credits" }, ["code", "credits"]), { field: "credits", desc: true });
  assert.deepEqual(parse.parseSort({ sort: "code" }, ["code", "credits"]), { field: "code", desc: false });
  assert.equal(parse.parseSort({}, ["code"]), undefined);
  assert.throws(() => parse.parseSort({ sort: "secret" }, ["code", "credits"]), badRequest("sort must be one of code, credits, with a - in front for the other way round", "sort"));
  assert.throws(() => parse.parseSort({ sort: "-" }, ["code"]), badRequest("sort must be one of code, with a - in front for the other way round", "sort"));
});

test("a link field holds an array of ids: left out is undefined, duplicates collapse, anything else is a 400 naming the field", () => {
  assert.equal(parse.linkIds({}, "tagIds"), undefined);
  assert.deepEqual(parse.linkIds({ tagIds: ["a", "b", "a"] }, "tagIds"), ["a", "b"]);
  assert.deepEqual(parse.linkIds({ tagIds: [] }, "tagIds"), []);
  assert.throws(() => parse.linkIds({ tagIds: "a" }, "tagIds"), badRequest("tagIds must be an array of ids", "tagIds"));
  assert.throws(() => parse.linkIds({ tagIds: [1] }, "tagIds"), badRequest("tagIds must be an array of ids", "tagIds"));
  assert.throws(() => parse.linkIds({ tagIds: Array.from({ length: 201 }, (_, i) => String(i)) }, "tagIds"), badRequest("tagIds can hold at most 200 ids", "tagIds"));
});

test("repeated and nested query values are read as text values or refused", () => {
  assert.deepEqual(parse.textValues({ status: ["a", "b"] }, "status"), ["a", "b"]);
  assert.deepEqual(parse.textValues({ status: "a" }, "status"), ["a"]);
  assert.deepEqual(parse.textValues({}, "status"), []);
  assert.equal(parse.textValues({ status: { x: "1" } }, "status"), null);
});

test("an instant bound is written in UTC to the millisecond, as the datetime kind stores it, and needs a zone", () => {
  assert.equal(parse.parseBound({ atMin: "2031-04-10T09:30:00+02:00" }, "atMin", "instant"), "2031-04-10T07:30:00.000Z");
  assert.equal(parse.parseBound({ atMin: "2031-04-10 09:30Z" }, "atMin", "instant"), "2031-04-10T09:30:00.000Z");
  for (const bad of ["2031-04-10T09:30:00", "2031-04-10", "2031-02-30T10:00:00Z", "soon"])
    assert.throws(() => parse.parseBound({ atMin: bad }, "atMin", "instant"), badRequest("atMin must be a date and time with a zone, written like 2031-01-31T09:30:00Z", "atMin"), bad);
});

test("a money bound is a decimal text with at most the currency's decimals", () => {
  assert.equal(parse.parseBound({ priceMin: "10.50" }, "priceMin", "money", 2), "10.50");
  assert.equal(parse.parseBound({ priceMin: "-3" }, "priceMin", "money", 2), "-3");
  assert.equal(parse.parseBound({ priceMin: "1000" }, "priceMin", "money", 0), "1000");
  assert.throws(() => parse.parseBound({ priceMin: "10.505" }, "priceMin", "money", 2), badRequest("priceMin must have at most 2 decimals", "priceMin"));
  assert.throws(() => parse.parseBound({ priceMin: "1.5" }, "priceMin", "money", 0), badRequest("priceMin must have at most 0 decimals", "priceMin"));
  for (const bad of ["abc", "1e5", "9999999999999999", "1,5"])
    assert.throws(() => parse.parseBound({ priceMin: bad }, "priceMin", "money", 2), badRequest("priceMin must be an amount", "priceMin"), bad);
});
