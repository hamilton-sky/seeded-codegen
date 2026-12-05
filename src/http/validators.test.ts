import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type ApiSpec, HOUSE_VALIDATORS, RESOURCE_VALIDATORS, specShapeErrors, validateHouseSpec } from "./spec";

const repo = join(__dirname, "..", "..");

/** Every spec the repo ships for the house stack: targets/*\/spec.json, examples/http, examples/business, src/fixtures. */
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

const OPS = ["create", "list", "get", "update", "delete"];
const res = (name: string, path: string, extra: Record<string, unknown>) => ({ name, path, fields: [{ name: "title", type: "string" }], refs: [], operations: OPS, filters: [], counters: [], ...extra });

/** Field-option and hook/action errors in two resources, plus a v2 error, business errors, bad checks and a bad ui. */
const MIXED = {
  resources: [
    res("Alpha", "alphas", {
      fields: [{ name: "title", type: "string" }, { name: "due", type: "string", format: "date", default: "soon" }, { name: "kind", type: "integer", values: ["a"] }],
      hooks: ["onSave", "beforeCreate", "beforeCreate"],
      actions: [{ name: "Bad Name" }],
      stateMachine: { field: "missing", transitions: [] },
    }),
    res("Beta", "betas", {
      operations: ["create", "list"],
      fields: [{ name: "title", type: "string" }, { name: "tag", type: "string", values: ["x", "x"] }],
      filters: ["nope"],
      hooks: ["beforeDelete"],
      actions: "archive",
    }),
  ],
  checks: [{ name: "Bad", description: "", steps: [] }],
  ui: { kit: "bootstrap", theme: "neon", motion: "wild", colour: "red" },
} as unknown as ApiSpec;

/** What validateHouseSpec returned for MIXED before the validators became a list (commit e6572a0). */
const MIXED_TODAY = [
  'Beta: filter "nope" is not a field. Fields: title, tag.',
  "Alpha.stateMachine.field must name a field of Alpha.",
  "Alpha.stateMachine.transitions must be an array of 1 to 30 transitions.",
  'Alpha.due: default must be a date written YYYY-MM-DD; got "soon".',
  "Alpha.kind: values only apply to string fields.",
  'Alpha: hook "onSave" is not a hook. Hooks: beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete.',
  'Alpha: hook "beforeCreate" is listed twice.',
  'Alpha: action name "Bad Name" must match ^[a-z][a-z0-9-]*$ (lower-case letters, digits and dashes, starting with a letter).',
  'Beta.tag: values[1] "x" is listed twice.',
  "Beta: actions must be an array of { name, label? }.",
  'Beta: hook "beforeDelete" would never run: the resource has no "delete" operation.',
  "checks[0]: name must match ^[a-z][a-z0-9_]{0,40}$",
  "checks[0]: description must be a non-empty string.",
  "checks[0]: steps must be an array of 1 to 50 steps.",
  "ui.colour is not a ui option (kit, theme, motion, layout, home).",
  "ui.kit must be one of panel-frame-ui, shadcn, mui.",
  "ui.theme must be one of default, dark-compact, ocean, paper, terminal.",
  "ui.motion must be one of none, subtle, full.",
];

test("HOUSE_VALIDATORS and RESOURCE_VALIDATORS are the named validators, in order", () => {
  assert.deepEqual(
    HOUSE_VALIDATORS.map((v) => v.name),
    ["validateApiSpec", "businessErrors", "resourceOptionErrors", "checkErrors", "uiOptionErrors", "limitErrors", "presentationErrors", "kindErrors", "fileErrors", "layoutErrors", "iconErrors", "ruleErrors", "deprecatedErrors", "storageErrors"],
  );
  assert.deepEqual(
    RESOURCE_VALIDATORS.map((v) => v.name),
    ["fieldOptionErrors", "hookAndActionErrors", "listErrors"],
  );
});

test("field-option and hook errors in two resources, bad checks and a bad ui give today's messages, in today's order", () => {
  assert.deepEqual(validateHouseSpec(MIXED), MIXED_TODAY);
  assert.deepEqual(
    HOUSE_VALIDATORS.flatMap((v) => v(MIXED)),
    MIXED_TODAY,
  );
});

test("resourceOptionErrors runs RESOURCE_VALIDATORS resource by resource", () => {
  const resourceOptionErrors = HOUSE_VALIDATORS.find((v) => v.name === "resourceOptionErrors")!;
  const perResource = MIXED.resources.flatMap((r) => RESOURCE_VALIDATORS.flatMap((v) => v(r, MIXED)));
  assert.deepEqual(resourceOptionErrors(MIXED), perResource);
  assert.deepEqual(perResource, MIXED_TODAY.slice(3, 11));
});

test("every shipped spec gives the same messages through the list as validateHouseSpec", () => {
  let checked = 0;
  for (const p of shippedSpecs()) {
    const spec = JSON.parse(readFileSync(join(repo, p), "utf8")) as unknown;
    if (specShapeErrors(spec).length) continue;
    const s = spec as ApiSpec;
    assert.deepEqual(
      HOUSE_VALIDATORS.flatMap((v) => v(s)),
      validateHouseSpec(s),
      p,
    );
    checked++;
  }
  assert.ok(checked >= 15, `checked ${checked} shipped specs`);
});
