import { test } from "node:test";
import { strict as assert } from "node:assert";
import { CURRENCIES, decimalOf, isPhone, minorOf, moneyPattern, normalizeDateTime, scaleOf, storedLiteral, URL_PATTERN } from "./formats";

test("a currency fixes the decimals: 2 by default, 0 for yen and won, 3 for dinars", () => {
  assert.deepEqual(["EUR", "USD", "GBP"].map(scaleOf), [2, 2, 2]);
  assert.deepEqual(["JPY", "KRW", "CLP", "ISK", "VND"].map(scaleOf), [0, 0, 0, 0, 0]);
  assert.deepEqual(["KWD", "BHD", "JOD", "OMR", "TND"].map(scaleOf), [3, 3, 3, 3, 3]);
  assert.ok(CURRENCIES.includes("EUR") && CURRENCIES.includes("JPY") && CURRENCIES.includes("KWD"));
  assert.deepEqual([...CURRENCIES], [...CURRENCIES].sort(), "listed in order, once each");
  assert.equal(new Set(CURRENCIES).size, CURRENCIES.length);
});

test("minorOf and decimalOf: whole minor units, never a float", () => {
  assert.equal(minorOf("12.50", 2), 1250);
  assert.equal(minorOf(12.5, 2), 1250);
  assert.equal(minorOf("-0.05", 2), -5);
  assert.equal(minorOf("7", 0), 7);
  assert.equal(minorOf("1.234", 3), 1234);
  assert.equal(minorOf("12.505", 2), undefined, "more decimals than the currency has");
  assert.equal(minorOf("1.5", 0), undefined);
  assert.equal(minorOf("abc", 2), undefined);
  assert.equal(minorOf("90071992547409.92", 2), undefined, "past 2^53 minor units");
  assert.equal(decimalOf(1250, 2), "12.50");
  assert.equal(decimalOf(-5, 2), "-0.05");
  assert.equal(decimalOf(7, 0), "7");
  assert.equal(decimalOf(1234, 3), "1.234");
  assert.equal(decimalOf(0, 3), "0.000");
  for (const text of ["0.01", "-123456.78", "9007199254740.99"]) assert.equal(decimalOf(minorOf(text, 2)!, 2), text);
});

test("moneyPattern is the exact scale: 12.50 but not 12.5 or 12.505", () => {
  const eur = moneyPattern(2);
  assert.ok(eur.test("12.50") && eur.test("-0.05") && eur.test("0.00"));
  assert.ok(!eur.test("12.5") && !eur.test("12.505") && !eur.test("12") && !eur.test("1e3"));
  assert.ok(moneyPattern(0).test("12") && !moneyPattern(0).test("12.0"));
});

test("normalizeDateTime: UTC to the millisecond, a zone required, real calendar days only", () => {
  assert.equal(normalizeDateTime("2031-04-10T09:30:00Z"), "2031-04-10T09:30:00.000Z");
  assert.equal(normalizeDateTime("2031-04-10T11:30:00+02:00"), "2031-04-10T09:30:00.000Z");
  assert.equal(normalizeDateTime("2031-04-10T09:30Z"), "2031-04-10T09:30:00.000Z");
  assert.equal(normalizeDateTime("2031-04-10T09:30:00.1239Z"), "2031-04-10T09:30:00.123Z");
  assert.equal(normalizeDateTime("2031-04-10T09:30:00-00:00"), "2031-04-10T09:30:00.000Z");
  assert.equal(normalizeDateTime("2031-04-10T00:30:00+01:00"), "2031-04-09T23:30:00.000Z");
  assert.equal(normalizeDateTime("2032-02-29T12:00:00Z"), "2032-02-29T12:00:00.000Z");
  for (const bad of ["2031-04-10T09:30:00", "2031-04-10", "2031-02-30T10:00:00Z", "2031-13-01T10:00:00Z", "2031-04-10T24:00:00Z", "2031-04-10T09:60:00Z", "2031-04-10 09:30:00Z", "tomorrow", "2031-04-10T09:30:00+24:00"])
    assert.equal(normalizeDateTime(bad), undefined, bad);
});

test("web addresses and phone numbers", () => {
  for (const ok of ["http://a.example", "https://a.example/path?x=1#y", "https://localhost:8080"]) assert.ok(URL_PATTERN.test(ok), ok);
  for (const bad of ["a.example", "ftp://a.example", "https://", "https://a b.example", "javascript:alert(1)"]) assert.ok(!URL_PATTERN.test(bad), bad);
  for (const ok of ["+44 20 7946 0001", "(020) 7946-0001", "020.7946.0001"]) assert.ok(isPhone(ok), ok);
  for (const bad of ["12345", "call me maybe", "1".repeat(21), "+44 20 7946 000a", "-- -- -- --"]) assert.ok(!isPhone(bad), bad);
});

test("storedLiteral: a where value takes the form the database holds", () => {
  assert.equal(storedLiteral("datetime", undefined, "2031-04-10T11:30:00+02:00"), "2031-04-10T09:30:00.000Z");
  assert.equal(storedLiteral("datetime", undefined, "now"), "now");
  assert.equal(storedLiteral("money", "EUR", 12.5), "12.50");
  assert.equal(storedLiteral("money", "JPY", "7"), "7");
  assert.equal(storedLiteral("money", "EUR", "1.234"), "1.234");
  assert.equal(storedLiteral("string", undefined, "x"), "x");
});
