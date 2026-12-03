import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv from "ajv";
import { type ApiSpec, HOUSE_SPEC_JSON_SCHEMA, specShapeErrors, validateHouseSpec } from "./spec";

const repo = join(__dirname, "..", "..");

/** targets/*\/spec.json, examples/http/*.spec.json, examples/business/*.spec.json and src/fixtures/*.spec.json. */
function shippedSpecs(): string[] {
  const inDir = (dir: string): string[] =>
    readdirSync(join(repo, dir))
      .filter((f) => f.endsWith(".spec.json"))
      .sort()
      .map((f) => `${dir}/${f}`);
  const targets = readdirSync(join(repo, "targets"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && readdirSync(join(repo, "targets", d.name)).includes("spec.json"))
    .map((d) => `targets/${d.name}/spec.json`)
    .sort();
  return [...targets, ...inDir("examples/http"), ...inDir("examples/business"), ...inDir("src/fixtures")];
}

const read = (p: string): unknown => JSON.parse(readFileSync(join(repo, p), "utf8"));

/** The schema compiled by ajv as spec.md § Story 7 names it; answers the errors, none when the spec validates. */
function houseValidator(): (spec: unknown) => string[] {
  const validate = new Ajv({ allowUnionTypes: true }).compile(HOUSE_SPEC_JSON_SCHEMA);
  return (spec) => (validate(spec) ? [] : (validate.errors ?? []).map((e) => `${e.instancePath} ${e.message}`));
}

test("HOUSE_SPEC_JSON_SCHEMA compiles with ajv", () => {
  assert.equal(typeof houseValidator(), "function");
});

test("every shipped spec the house validators accept validates against HOUSE_SPEC_JSON_SCHEMA", () => {
  const check = houseValidator();
  const checked: string[] = [];
  for (const p of shippedSpecs()) {
    const spec = read(p);
    if (specShapeErrors(spec).length || validateHouseSpec(spec as ApiSpec).length) continue;
    assert.deepEqual(check(spec), [], `${p} should validate against the house schema`);
    checked.push(p);
  }
  // An empty glob or a spec the validators started refusing must not pass this test unnoticed.
  const required = [
    "targets/booking/spec.json",
    "targets/inventory/spec.json",
    "targets/orders/spec.json",
    "targets/projects/spec.json",
    "examples/business/helpdesk.spec.json",
    "src/fixtures/held-parent.spec.json",
    "src/fixtures/hooked-parent.spec.json",
    "src/fixtures/python-computed.spec.json",
    "src/fixtures/python-rules.spec.json",
  ];
  for (const p of required) assert.ok(checked.includes(p), `${p} was checked`);
});

test("a spec with an unknown top-level key, or an unknown ui.kit, does not validate", () => {
  const check = houseValidator();
  const base = read("targets/orders/spec.json") as Record<string, unknown>;
  assert.deepEqual(check(base), []);
  assert.notDeepEqual(check({ ...base, colour: "red" }), [], "an unknown top-level key");
  assert.notDeepEqual(check({ ...base, ui: { kit: "bootstrap" } }), [], "an unknown ui.kit");
  assert.notDeepEqual(check({ ...base, ui: { kit: "mui", shade: "dark" } }), [], "an unknown ui key");
});
