// node --test trial/phase4/design-score.test.mjs: the pure parts of design-score.mjs.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { CRITERIA, automated, coin, finalScore, rubricScore } from "./design-score.mjs";

const clean = (extra = []) => ["default", "long"].flatMap((profile) => ["desktop", "phone"].map((viewport) => ({
  profile, viewport,
  violations: [{ rule: "metric:row-height", page: "things-list", detail: "52" }, ...extra.filter((v) => !v.only || v.only === `${profile}.${viewport}`)],
})));

test("a clean app scores 100 on every automated part", () => {
  const a = automated(clean());
  assert.equal(a.score, 100);
  assert.deepEqual(a.missing, []);
});

test("overflow and axe cost 5 each, once per distinct rule and page", () => {
  const a = automated(clean([
    { rule: "box-overflow", page: "things-list" }, { rule: "box-overflow", page: "things-list" },
    { rule: "axe:color-contrast", page: "things-list" },
  ]));
  // the overflow repeats in all four runs: 4 distinct (profile, viewport) entries
  assert.equal(a.parts.overflow, 80);
  assert.equal(a.parts.axe, 95);
});

test("a UUID link or a heading that is a UUID spoils the title part; density follows the request", () => {
  const a = automated(clean([{ rule: "metric:title-uuid", page: "things-list" }]), { compact: false });
  assert.equal(a.parts.title, 0);
  const tight = automated(clean(), { compact: true });
  assert.equal(tight.parts.density, 0, "52 px rows are not compact");
});

test("the phone nav rules cost 50 each at phone width only", () => {
  const a = automated(clean([{ rule: "phone-nav", page: "things-list", only: "default.phone" }, { rule: "phone-nav", page: "x", only: "default.desktop" }]));
  assert.equal(a.parts.phoneNav, 50);
});

test("an app that never started scores 0", () => {
  assert.equal(automated([]).score, 0);
});

test("the rubric averages calls and the final score weighs 40/60", () => {
  const call = (n) => Object.fromEntries(CRITERIA.map((c) => [c, n]));
  assert.equal(rubricScore([call(4), call(2)]).score, 75);
  assert.equal(finalScore(100, 50), 70);
});

test("the A/B coin is reproducible and not constant", () => {
  assert.equal(coin("a"), coin("a"));
  const flips = new Set(Array.from({ length: 20 }, (_, i) => coin(`k${i}`)));
  assert.equal(flips.size, 2);
});
