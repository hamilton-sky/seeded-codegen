import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";
import { buildApiModel } from "../http/generate";
import { LONG_NUMBER, LONG_TEXT_LENGTH, LONG_TOKEN_LENGTH, sampleBody, samplesFor, UNICODE_SAMPLE, uiPages } from "./samples";

const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "longtext.spec.json"), "utf8")) as ApiSpec;
const model = buildApiModel(spec);
const project = model.resources.find((r) => r.name === "Project")!;
const task = model.resources.find((r) => r.name === "Task")!;

test("longtext.spec.json is a valid spec with two resources, a ref, a values field, long strings and numbers", () => {
  assert.deepEqual(validateApiSpec(spec), []);
  assert.equal(spec.resources.length, 2);
  assert.ok(task.allFields.some((f) => f.isRef));
  assert.ok(task.fields.some((f) => f.values), "a values field besides the state field");
  assert.ok(project.sm, "a state machine with long state names");
  assert.ok(project.allFields.some((f) => f.type === "number") && task.allFields.some((f) => f.type === "integer"));
});

test("the default profile is unchanged: <Label> <n>, user<n>@example.com, min 1", () => {
  const p = sampleBody(project, model).body;
  assert.equal(p.name, "Name 1");
  assert.equal(p.sponsorEmail, "user1@example.com");
  assert.equal(p.budget, 1);
  assert.deepEqual(samplesFor(model, "default"), uiPages(model).samples);
});

test("the long profile: text at 160, an unbroken 90-character token, mixed Unicode, a 64-character email local part, big numbers", () => {
  const p = sampleBody(project, model, 1, "long").body as Record<string, string | number>;
  assert.equal((p.name as string).length, LONG_TEXT_LENGTH);
  assert.match(p.name as string, / /, "prose has spaces to wrap at");
  assert.equal((p.summary as string).length, LONG_TOKEN_LENGTH);
  assert.doesNotMatch(p.summary as string, /\s/);
  assert.ok((p.reference as string).startsWith(UNICODE_SAMPLE));
  const [local, domain] = (p.sponsorEmail as string).split("@");
  assert.equal(local!.length, 64);
  assert.ok(domain!.length > 40);
  assert.equal(p.budget, LONG_NUMBER);
  const t = sampleBody(task, model, 1, "long").body as Record<string, number>;
  assert.equal(t.hours, 9_999_999, "an integer stays whole");
  assert.equal(t.rate, LONG_NUMBER);
});

test("the long profile picks the longest value of a values field and moves the parent into its long state before the child", () => {
  assert.equal(sampleBody(task, model, 1, "long").body.priority, "urgent-escalated-to-regional-director");
  const { longSamples } = uiPages(model);
  assert.deepEqual(longSamples[1]!.moves, [{ resource: "projects", transition: "submit-for-review" }]);
});

test("the long profile keeps a ref a ref, and a unique field distinct from the ordinary row's", () => {
  const long = sampleBody(task, model, 1, "long");
  assert.deepEqual(long.refs, { projectId: "projects" });
  assert.notEqual(sampleBody(project, model, 1, "long").body.name, sampleBody(project, model, 1, "default").body.name);
});

test("maxLength (when the spec has one) and max cap the long values", () => {
  const capped = buildApiModel({
    resources: [{
      name: "Thing", path: "things",
      fields: [{ name: "label", type: "string", maxLength: 40 } as never, { name: "qty", type: "integer", max: 12 }, { name: "ratio", type: "number", min: 0, max: 0.5 }],
      refs: [], operations: ["create", "list", "get"], filters: [], counters: [],
    }],
  });
  const body = sampleBody(capped.resources[0]!, capped, 1, "long").body as Record<string, string | number>;
  assert.ok((body.label as string).length <= 40 && (body.label as string).length > 30, `label ${(body.label as string).length}`);
  assert.equal(body.qty, 12);
  assert.equal(body.ratio, 0.5);
});

test("a values field takes its longest value, and a date stays a date", () => {
  const withDate = buildApiModel({
    resources: [{
      name: "Event", path: "events",
      fields: [{ name: "when", type: "string", format: "date" }, { name: "kind", type: "string", values: ["a", "much-longer-kind", "mid"] }],
      refs: [], operations: ["create", "list", "get"], filters: [], counters: [],
    }],
  });
  const body = sampleBody(withDate.resources[0]!, withDate, 1, "long").body;
  assert.equal(body.kind, "much-longer-kind");
  assert.match(body.when as string, /^\d{4}-\d{2}-\d{2}$/);
});

test("ui-pages.json carries both profiles, parents first, with the same resources", () => {
  const pages = uiPages(model);
  assert.deepEqual(pages.longSamples.map((s) => s.resource), pages.samples.map((s) => s.resource));
  assert.deepEqual(pages.longSamples.map((s) => s.resource), ["projects", "tasks"]);
});
