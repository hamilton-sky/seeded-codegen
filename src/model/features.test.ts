// Loaded first, on its own: features.ts must load without the rest of the generator having been loaded before it.
import { BUSINESS_FEATURES, SPEC_FEATURES, type SpecFeature, specFeatures } from "./features";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { businessFeatures } from "../http/business";
import { type ApiSpec, specShapeErrors, validateHouseSpec } from "../http/spec";
import { buildApiModel } from "./api-model";

const repo = join(__dirname, "..", "..");

/** Every spec the generator ships: targets/*\/spec.json, examples/**\/*.spec.json and src/fixtures/*.spec.json. */
function shippedSpecs(): string[] {
  const found: string[] = [];
  for (const t of readdirSync(join(repo, "targets")).sort()) {
    if (existsSync(join(repo, "targets", t, "spec.json"))) found.push(`targets/${t}/spec.json`);
  }
  const walk = (rel: string): void => {
    for (const name of readdirSync(join(repo, rel)).sort()) {
      const r = `${rel}/${name}`;
      if (statSync(join(repo, r)).isDirectory()) walk(r);
      else if (name.endsWith(".spec.json")) found.push(r);
    }
  };
  walk("examples");
  for (const f of readdirSync(join(repo, "src", "fixtures")).sort()) if (f.endsWith(".spec.json")) found.push(`src/fixtures/${f}`);
  return found;
}

const OPS = ["create", "list", "get", "update", "delete"];
const note = (extra: Record<string, unknown> = {}) => ({ name: "Note", path: "notes", fields: [{ name: "title", type: "string" }], refs: [], filters: [], counters: [], operations: OPS, ...extra });
const model = (spec: unknown) => {
  assert.deepEqual(validateHouseSpec(spec as ApiSpec), [], JSON.stringify(spec));
  return buildApiModel(spec as ApiSpec);
};

test("SPEC_FEATURES are the twenty-four features; the business rules are the nineteen businessFeatures can name", () => {
  assert.deepEqual([...SPEC_FEATURES].sort(), ["actions", "aggregates", "archive", "audit", "auth", "capacity", "computed", "csv", "files", "hooks", "jobs", "monotonic", "noOverlap", "number", "owner", "permissions", "readOnly", "stateMachine", "ui", "uniqueRules", "userFields", "webhooks", "whileParent", "workspaces"]);
  assert.equal(new Set(SPEC_FEATURES).size, SPEC_FEATURES.length, "no duplicates");
  assert.deepEqual([...BUSINESS_FEATURES].sort(), ["aggregates", "archive", "audit", "auth", "capacity", "computed", "jobs", "monotonic", "noOverlap", "number", "owner", "permissions", "readOnly", "stateMachine", "uniqueRules", "userFields", "webhooks", "whileParent", "workspaces"]);
  for (const f of BUSINESS_FEATURES) assert.ok(SPEC_FEATURES.includes(f), `${f} is a spec feature`);
});

test("specFeatures: a plain spec uses nothing; ui only when asked for", () => {
  const plain = model({ resources: [note()] });
  assert.deepEqual(specFeatures(plain), []);
  assert.deepEqual(specFeatures(plain, {}), []);
  assert.deepEqual(specFeatures(plain, { ui: false }), []);
  assert.deepEqual(specFeatures(plain, { ui: true }), ["ui"]);
});

test("specFeatures: hooks and actions count when the lists are not empty; empty jobs and webhooks use nothing", () => {
  assert.deepEqual(specFeatures(model({ resources: [note({ hooks: ["beforeCreate"] })] })), ["hooks"]);
  assert.deepEqual(specFeatures(model({ resources: [note({ actions: [{ name: "archive" }] })] })), ["actions"]);
  assert.deepEqual(specFeatures(model({ resources: [note({ hooks: [], actions: [] })] })), []);
  assert.deepEqual(specFeatures(model({ resources: [note()], jobs: [], webhooks: [] })), []);
  assert.deepEqual(specFeatures(model({ resources: [note()], webhooks: [{ name: "out", urlEnv: "OUT_URL", events: ["Note.created"] }] })), ["webhooks"]);
  assert.deepEqual(specFeatures(model({ resources: [note()], jobs: [{ name: "nightly", every: "1d", custom: true }] })), ["jobs"]);
});

test("specFeatures agrees with businessFeatures on the business rules of every shipped spec, sorted and without duplicates", () => {
  const specs = shippedSpecs();
  assert.ok(specs.length >= 20, `found ${specs.length} specs`);
  let checked = 0;
  const seen = new Set<SpecFeature>();
  for (const rel of specs) {
    const spec = JSON.parse(readFileSync(join(repo, rel), "utf8")) as ApiSpec;
    if (specShapeErrors(spec).length || validateHouseSpec(spec).length) continue; // an invalid fixture has no model
    checked++;
    for (const ui of [false, true]) {
      const used = specFeatures(buildApiModel(spec), { ui });
      assert.deepEqual(used, [...used].sort(), `${rel}: sorted`);
      assert.equal(new Set(used).size, used.length, `${rel}: no duplicates`);
      assert.deepEqual(used.filter((f) => BUSINESS_FEATURES.includes(f)), businessFeatures(spec), `${rel}: the business rules`);
      assert.equal(used.includes("ui"), ui, `${rel}: ui exactly when asked for`);
      for (const f of used) seen.add(f);
    }
  }
  assert.ok(checked >= 15, `checked ${checked} valid specs`);
  for (const f of SPEC_FEATURES) assert.ok(seen.has(f), `some shipped spec uses ${f}`);
});

test("specFeatures on helpdesk names every business rule it uses, hooks and actions included", () => {
  const spec = JSON.parse(readFileSync(join(repo, "examples/business/helpdesk.spec.json"), "utf8")) as ApiSpec;
  const used = specFeatures(buildApiModel(spec), { ui: true });
  for (const f of ["aggregates", "auth", "computed", "jobs", "owner", "permissions", "readOnly", "stateMachine", "ui", "webhooks", "whileParent"] as const) assert.ok(used.includes(f), `${f}: ${JSON.stringify(used)}`);
});
