// What a generated flow says for the Phase 2 kinds: the value typed and the text the page shows, as `{ input, shown }`,
// and the long profile of the samples (long text, tags at their limits).
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel } from "../model/api-model";
import type { ApiSpec } from "../http/spec";
import { uiValue } from "./render-stepper";
import { sampleBody } from "./samples";

const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "targets", "kinds", "spec.json"), "utf8")) as ApiSpec;
const model = buildApiModel(spec);
const event = model.resources.find((r) => r.name === "Event")!;
const field = (name: string) => event.allFields.find((f) => f.name === name)!;

test("uiValue: a moment is typed in the local zone and shown with it; money, percent and tags are typed and shown their own ways", () => {
  assert.deepEqual(uiValue(field("startsAt"), "2031-04-10T09:30:00.000Z"), { input: "2031-04-10T09:30", shown: "2031-04-10 09:30 UTC" });
  assert.deepEqual(uiValue(field("startsAt"), "2031-04-10T09:30:15.000Z"), { input: "2031-04-10T09:30:15", shown: "2031-04-10 09:30:15 UTC" });
  assert.deepEqual(uiValue(field("ticketPrice"), "25.50"), { input: "25.50", shown: "€25.50" });
  assert.deepEqual(uiValue(field("discount"), 12.5), { input: "12.5", shown: "12.5%" });
  assert.deepEqual(uiValue(field("labels"), ["a", "b"]), { input: "a, b", shown: "a b" });
  assert.equal(uiValue(field("title"), "Jazz"), "Jazz");
  assert.equal(uiValue(field("website"), "https://a.example"), "https://a.example", "a url is typed and shown the same");
});

test("the samples hold a valid body of every kind, in the default and the long profile", () => {
  for (const [n, profile] of [[1, "default"], [2, "default"], [1, "long"]] as const) {
    const { body } = sampleBody(event, model, n, profile);
    assert.match(String(body.startsAt), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.ok(Date.parse(String(body.endsAt)) > Date.parse(String(body.startsAt)));
    assert.match(String(body.ticketPrice), /^\d+\.\d{2}$/);
    assert.ok(Array.isArray(body.audience) && (body.audience as string[]).every((t) => ["members", "guests", "press"].includes(t)));
    assert.ok(Array.isArray(body.labels) && new Set(body.labels as string[]).size === (body.labels as string[]).length);
  }
});
