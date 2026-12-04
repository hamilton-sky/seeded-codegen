// The TypeScript twin of python-runtime/tests/test_kinds.py: the value rules the zod schemas run, in the server and in
// the browser. The file is the app's src/shared/kinds.ts, so it is compiled here from backend-runtime/optional/kinds.ts.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { transpileModule, ModuleKind, ScriptTarget } from "typescript";
import { repoAsset } from "../shared/assets";

type Kinds = {
  datetimeProblem(text: string): "zone" | "invalid" | undefined;
  normalizeDateTime(text: string): string;
  isUrl(text: string): boolean;
  isPhone(text: string): boolean;
  hasTwoDecimals(value: number): boolean;
  moneyProblem(text: string, scale: number): "format" | "decimals" | "big" | undefined;
  moneyMinor(text: string, scale: number): number;
  decimalOfMinor(minor: number | bigint | string, scale: number): string;
  divideHalfEven(sum: bigint, count: bigint): bigint;
  normalizeTags(raw: string[], rules: { values?: string[] }): string[];
  tagsProblem(raw: string[], rules: { values?: string[]; min: number; max: number; messages: Record<string, string> }): string | undefined;
};
const source = readFileSync(repoAsset("backend-runtime", "optional", "kinds.ts"), "utf8");
const js = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText;
const exported: Record<string, unknown> = {};
new Function("exports", js)(exported);
const k = exported as unknown as Kinds;

test("a datetime is stored in UTC, to the millisecond", () => {
  const cases: [string, string][] = [
    ["2031-04-10T09:30:00Z", "2031-04-10T09:30:00.000Z"],
    ["2031-04-10T11:30:00+02:00", "2031-04-10T09:30:00.000Z"],
    ["2031-04-10T09:30Z", "2031-04-10T09:30:00.000Z"],
    ["2031-04-10T09:30:00.1239Z", "2031-04-10T09:30:00.123Z"],
    ["2031-04-10T00:30:00+01:00", "2031-04-09T23:30:00.000Z"],
    ["2032-02-29T12:00:00Z", "2032-02-29T12:00:00.000Z"],
  ];
  for (const [text, stored] of cases) {
    assert.equal(k.datetimeProblem(text), undefined, text);
    assert.equal(k.normalizeDateTime(text), stored, text);
  }
});

test("a datetime needs a real instant with a zone", () => {
  const cases: [string, string][] = [
    ["2031-04-10T09:30:00", "zone"], ["2031-04-10T09:30", "zone"], ["2031-04-10", "invalid"], ["2031-02-30T10:00:00Z", "invalid"],
    ["2031-04-10T24:00:00Z", "invalid"], ["2031-04-10 09:30:00Z", "invalid"], ["2031-04-10T09:30:00+24:00", "invalid"], ["tomorrow", "invalid"],
    ["٢٠٣١-٠٤-١٠T٠٩:٣٠:٠٠Z", "invalid"],
  ];
  for (const [text, why] of cases) assert.equal(k.datetimeProblem(text), why, text);
});

test("urls, phones and percents", () => {
  for (const u of ["http://a.example", "https://a.example/p?x=1#y", "https://localhost:8080"]) assert.ok(k.isUrl(u), u);
  for (const u of ["a.example", "ftp://a.example", "https://", "https://a b.example"]) assert.ok(!k.isUrl(u), u);
  for (const p of ["+44 20 7946 0001", "(020) 7946-0001", "020.7946.0001"]) assert.ok(k.isPhone(p), p);
  for (const p of ["12345", "call me maybe", "1".repeat(21), "+44 20 7946 000a"]) assert.ok(!k.isPhone(p), p);
  for (const v of [0, 12.5, 0.25, 99.99, 100]) assert.ok(k.hasTwoDecimals(v), String(v));
  for (const v of [12.345, 0.001]) assert.ok(!k.hasTwoDecimals(v), String(v));
});

test("money is whole minor units", () => {
  assert.equal(k.moneyProblem("12.50", 2), undefined);
  assert.equal(k.moneyProblem("12.5", 2), undefined);
  assert.equal(k.moneyProblem("12.505", 2), "decimals");
  assert.equal(k.moneyProblem("1.5", 0), "decimals");
  assert.equal(k.moneyProblem("abc", 2), "format");
  assert.equal(k.moneyProblem("1e3", 2), "format");
  assert.equal(k.moneyProblem("90071992547409.92", 2), "big");
  assert.equal(k.moneyMinor("12.5", 2), 1250);
  assert.equal(k.moneyMinor("-0.05", 2), -5);
  assert.equal(k.moneyMinor("7", 0), 7);
  assert.equal(k.moneyMinor("1.234", 3), 1234);
  assert.equal(k.decimalOfMinor(1250, 2), "12.50");
  assert.equal(k.decimalOfMinor(-5, 2), "-0.05");
  assert.equal(k.decimalOfMinor(7, 0), "7");
  assert.equal(k.decimalOfMinor(0, 3), "0.000");
  assert.equal(k.decimalOfMinor(10n ** 18n, 2), "10000000000000000.00", "a bigint past 2^53 stays exact");
  for (const text of ["0.01", "-123456.78", "9007199254740.99"]) assert.equal(k.decimalOfMinor(k.moneyMinor(text, 2), 2), text);
});

test("an average of money rounds half to even, as Python's does", () => {
  const cases: [number, number, number][] = [[3, 2, 2], [5, 2, 2], [7, 2, 4], [1, 3, 0], [2, 3, 1], [-3, 2, -2], [-5, 2, -2], [-7, 2, -4], [3051, 3, 1017], [10, 4, 2], [30, 4, 8]];
  for (const [total, count, want] of cases) assert.equal(k.divideHalfEven(BigInt(total), BigInt(count)), BigInt(want), `${total}/${count}`);
});

const messages = { notOne: 'not one: "{tag}"', length: "length", min: "too few", max: "too many" };

test("free tags are trimmed, lowercased and once each; tags with values are one of them", () => {
  assert.deepEqual(k.normalizeTags([" Jazz ", "OUTDOOR", "jazz"], {}), ["jazz", "outdoor"]);
  assert.deepEqual(k.normalizeTags(["b", "a", "b"], { values: ["a", "b"] }), ["b", "a"]);
  assert.equal(k.tagsProblem([" a ", "A"], { min: 0, max: 20, messages }), undefined);
  assert.equal(k.tagsProblem([""], { min: 0, max: 20, messages }), "length");
  assert.equal(k.tagsProblem(["x".repeat(41)], { min: 0, max: 20, messages }), "length");
  assert.equal(k.tagsProblem([], { min: 1, max: 20, messages }), "too few");
  assert.equal(k.tagsProblem(Array.from({ length: 21 }, (_, i) => `t${i}`), { min: 0, max: 20, messages }), "too many");
  assert.equal(k.tagsProblem(["z"], { values: ["a", "b"], min: 0, max: 3, messages }), 'not one: "z"');
  assert.equal(k.tagsProblem(["a", "a", "a"], { values: ["a", "b"], min: 0, max: 1, messages }), undefined);
});
