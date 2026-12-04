// classify: who can fix each probe rule and workflow failure. The table is the contract: a rule moves owner by editing one
// line of PROBE_RULES, and this test says what each currently is.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { LONG_TEXT_LENGTH } from "../web/samples";
import { chapterIds } from "../book";
import { CHAPTER_LIMITS, CHAPTER_TITLE, classifyProbe, classifyProbes, classifyWorkflow, PROBE_RULES, type ClassifyContext, type ProbeViolation } from "./classify";

const long160 = "L".repeat(LONG_TEXT_LENGTH);
const bounded = "B".repeat(40);
const ctx: ClassifyContext = { samples: [{ resource: "projects", body: { name: long160, code: bounded, budget: 5 } }] };
const v = (over: Partial<ProbeViolation>): ProbeViolation => ({
  rule: "clipped-text", resource: "projects", page: "projects-detail", cell: "panel-frame-ui/default", mode: "light", viewport: "phone",
  detail: "text is cut off", text: long160, png: "/x/a.png", ...over,
});

test("every rule the probes can report is in the table, and every spec-fixable rule names a chapter the book has", () => {
  const read = (...p: string[]): string => require("fs").readFileSync(require("path").join(__dirname, "..", "..", ...p), "utf8");
  const probes = read("assets", "layout-probes.js");
  const tool = read("tools", "screenshots.py");
  const rules = new Set([
    ...probes.matchAll(/add\("([a-z-]+)"/g), ...(/var RULES = \[([^\]]*)\]/.exec(probes)![1]!.matchAll(/"([a-z-]+)"/g)), ...tool.matchAll(/"rule": "([a-z-]+)"/g),
  ].map((m) => m[1]!));
  assert.ok(rules.size > 8, "found the probes' rules");
  for (const r of rules) assert.ok(r in PROBE_RULES, `rule ${r} is not classified`);
  for (const c of [CHAPTER_TITLE, CHAPTER_LIMITS, "checks", "finish-gate"]) assert.ok(chapterIds().includes(c), `${c} is a book chapter`);
});

// rule -> [what a spec change can fix, with the data below]
const TABLE: [string, Partial<ProbeViolation>, "spec" | "generator", string][] = [
  ["heading-uuid", { text: "Project: a7c1a9ff-7233-4d9e-a5c4-96d3aa3b749d" }, "spec", "a record with no human heading"],
  ["clipped-text", {}, "spec", "overflow on an unbounded field"],
  ["page-hscroll", {}, "spec", "overflow on an unbounded field"],
  ["box-overflow", {}, "spec", "overflow on an unbounded field"],
  ["table-cell", {}, "spec", "overflow on an unbounded field"],
  ["heading-lines", {}, "spec", "overflow on an unbounded field"],
  ["clipped-text", { text: bounded }, "generator", "overflow on a field that is already bounded (short sample)"],
  ["clipped-text", { text: "text that is in no sample at all, so nothing can be attributed" }, "generator", "no field to blame"],
  ["clipped-text", { text: "" }, "generator", "no text"],
  ["overlap", {}, "generator", "no spec change fixes it"],
  ["target-size", {}, "generator", "no spec change fixes it"],
  ["target-unreachable", {}, "generator", "no spec change fixes it"],
  ["dialog-fits", {}, "generator", "no spec change fixes it"],
  ["phone-nav", {}, "generator", "no spec change fixes it"],
  ["no-permanent-drawer-on-phone", {}, "generator", "no spec change fixes it"],
  ["nav-landmark", {}, "generator", "a nav landmark is missing"],
  ["nav-link-name", {}, "generator", "a menu link has no name"],
  ["some-future-rule", {}, "generator", "an unknown rule is the generator's until someone says otherwise"],
];
for (const [rule, over, owner, why] of TABLE) {
  test(`${rule}: ${owner} (${why})`, () => {
    const got = classifyProbe(v({ rule, ...over }), ctx);
    assert.equal(got.owner, owner);
    if (owner === "spec") {
      assert.ok(got.hint && got.hint.length > 20, "a spec-owned failure carries a hint");
      assert.equal(got.chapter, rule === "heading-uuid" ? CHAPTER_TITLE : CHAPTER_LIMITS);
    } else {
      assert.equal(got.hint, undefined, "a generator failure has nothing to tell the agent");
      assert.equal(got.chapter, undefined);
    }
  });
}

test("a11y rules are reported as a11y, layout rules as probe", () => {
  assert.equal(classifyProbe(v({ rule: "nav-landmark" })).kind, "a11y");
  assert.equal(classifyProbe(v({ rule: "nav-link-name" })).kind, "a11y");
  assert.equal(classifyProbe(v({ rule: "overlap" })).kind, "probe");
});

test("the title hint names the resource, and a resource that already has a title is the generator's", () => {
  const heading = v({ rule: "heading-uuid", text: "Project: a7c1a9ff-7233" });
  assert.match(classifyProbe(heading, ctx).hint ?? "", /`projects`.*`title`/);
  const withTitle: ClassifyContext = { spec: { resources: [{ path: "projects", title: ["name"] }] } };
  assert.equal(classifyProbe(heading, withTitle).owner, "generator");
  assert.equal(classifyProbe(heading, { spec: { resources: [{ path: "projects", title: [] }] } }).owner, "spec", "an empty title is none");
});

test("with the spec known, maxLength decides, not the sample's length: a bounded long field is the generator's, an unbounded short one the spec's", () => {
  const sample = { resource: "projects", body: { name: long160 } };
  const bounded160: ClassifyContext = { samples: [sample], spec: { resources: [{ path: "projects", fields: [{ name: "name", maxLength: 160 }] }] } };
  assert.equal(classifyProbe(v({}), bounded160).owner, "generator");
  const unbounded: ClassifyContext = { samples: [sample], spec: { resources: [{ path: "projects", fields: [{ name: "name" }] }] } };
  assert.equal(classifyProbe(v({}), unbounded).owner, "spec");
  assert.match(classifyProbe(v({}), unbounded).hint ?? "", /`projects\.name`.*`maxLength`/);
});

test("classifyProbes groups by owner, rule, resource and field, counts the cells, picks the phone's screenshot and puts spec-owned first", () => {
  const out = classifyProbes([
    v({ rule: "nav-landmark", resource: "tasks", page: "tasks-list", viewport: "desktop", png: "/x/nav.png" }),
    v({ page: "projects-detail", viewport: "desktop", mode: "light", png: "/x/d.png" }),
    v({ page: "projects-edit", viewport: "phone", mode: "dark", png: "/x/p.png" }),
    v({ page: "projects-detail", viewport: "phone", mode: "light", png: "/x/p2.png" }),
  ], ctx);
  assert.equal(out.length, 2, "three clipped-text violations on one field are one failure");
  assert.equal(out[0]!.owner, "spec", "spec-owned first");
  assert.equal(out[0]!.screenshot, "/x/p.png", "phone first");
  assert.match(out[0]!.message, /in 3 cells, 3 times/);
  assert.match(out[0]!.message, /pages: .*projects-detail.*projects-edit|pages: .*projects-edit.*projects-detail/);
  assert.equal(out[0]!.chapter, "limits");
  assert.equal(out[1]!.owner, "generator");
  assert.equal(out[1]!.hint, undefined);
});

test("workflow failures: a smoke is the generator's, a check the spec's (with the checks chapter), the custom-action block the person's", () => {
  const step = (action: string) => ({ index: 3, description: "Open the list", action, error: "the form did not submit\nsecond line" });
  const smoke = classifyWorkflow({ role: "smoke", stem: "app_smoke", site: "app", step: step("app_open_list") });
  assert.deepEqual([smoke.kind, smoke.owner, smoke.hint], ["workflow", "generator", undefined]);
  assert.match(smoke.message, /smoke workflow app_smoke failed at step 3 "Open the list" \(app_open_list\): the form did not submit$/);
  assert.equal(smoke.step, '3 "Open the list" (app_open_list)');
  const check = classifyWorkflow({ role: "check", stem: "app_check_rule", site: "app", step: step("http_assert_status") });
  assert.deepEqual([check.kind, check.owner, check.chapter], ["check", "spec", "checks"]);
  assert.ok(check.hint);
  assert.ok(chapterIds().includes("checks"));
  const custom = classifyWorkflow({ role: "check", stem: "app_check_rule", site: "app", step: step("app_action") });
  assert.deepEqual([custom.kind, custom.owner, custom.hint], ["check", "custom", undefined]);
  const noStep = classifyWorkflow({ role: "check", stem: "app_check_rule", site: "app", why: "it does not validate on the stepper: x" });
  assert.match(noStep.message, /does not validate/);
  assert.equal(noStep.owner, "spec");
});
