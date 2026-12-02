// Story 7: The house-stack JSON Schema accepts every spec we ship
// Calls HOUSE_SPEC_JSON_SCHEMA and API_SPEC_JSON_SCHEMA (dist/http/spec.js) and validates specs against the schema
// with ajv (`new Ajv({ allowUnionTypes: true })`), the repo's devDependency. "Today" is main at the branch point.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { FEATURE_SPECS, REPO, baselineDist, dist, plainSpec, readSpec, res, shippedSpecs } from './helpers.mjs';

/** The house schema (asserted first, so a missing export fails here) compiled by the repo's ajv. */
function houseValidator() {
  const { HOUSE_SPEC_JSON_SCHEMA } = dist('http/spec.js');
  assert.equal(typeof HOUSE_SPEC_JSON_SCHEMA, 'object', 'dist/http/spec.js should export HOUSE_SPEC_JSON_SCHEMA');
  assert.ok(existsSync(join(REPO, 'node_modules', 'ajv', 'package.json')), 'ajv should be installed (a devDependency)');
  const ajv = createRequire(join(REPO, 'package.json'))('ajv');
  const Ajv = ajv.default ?? ajv;
  const validate = new Ajv({ allowUnionTypes: true }).compile(HOUSE_SPEC_JSON_SCHEMA);
  return (spec) => (validate(spec) ? [] : validate.errors.map((e) => `${e.instancePath} ${e.message}`));
}

const OPS = ['create', 'list', 'get', 'update', 'delete'];
const one = (extra = {}, top = {}) => ({ resources: [res({ name: 'Note', path: 'notes', fields: [{ name: 'title', type: 'string' }], operations: OPS, ...extra })], ...top });

// - [ ] `HOUSE_SPEC_JSON_SCHEMA` (exported by `dist/http/spec.js`) is `API_SPEC_JSON_SCHEMA` plus the house stack's
//       additions: field `format` `email` or `date`, `values`, `readOnly`; ref `whileParent`; resource `hooks`,
//       `actions`, `stateMachine`, `computed`, `aggregates`, `owner`, `permissions`; top-level `checks`, `ui`, `auth`,
//       `jobs`, `webhooks`. It is built from the declarations the validators use (`HOOK_NAMES`,
//       `BUSINESS_JSON_SCHEMA`, the check-name pattern, the UI option ids).
test('HOUSE_SPEC_JSON_SCHEMA is API_SPEC_JSON_SCHEMA plus the house stack\'s additions, held to the validators\' own declarations', () => {
  const check = houseValidator();
  const { HOUSE_SPEC_JSON_SCHEMA: house, API_SPEC_JSON_SCHEMA: api, HOOK_NAMES } = dist('http/spec.js');
  for (const key of Object.keys(api.properties)) assert.ok(key in house.properties, `top-level ${key}`);
  for (const key of ['checks', 'ui', 'auth', 'jobs', 'webhooks']) assert.ok(key in house.properties, `top-level ${key} is an addition`);
  // Everything the v2 schema accepts is accepted; what it refuses for its own reasons is still refused.
  for (const p of ['examples/http/blog.spec.json', 'examples/http/todos.spec.json']) assert.deepEqual(check(readSpec(p)), [], p);
  assert.notDeepEqual(check({ resources: [] }), [], 'at least one resource');
  assert.notDeepEqual(check(one({ name: 'note' })), [], 'a resource name is PascalCase');
  assert.notDeepEqual(check({ ...plainSpec(), extra: true }), [], 'no unknown top-level key');
  assert.notDeepEqual(check(one({ colour: 'red' })), [], 'no unknown resource key');
  // Each addition is accepted.
  for (const [feature, { spec }] of Object.entries(FEATURE_SPECS)) assert.deepEqual(check(spec), [], `a spec using ${feature}`);
  for (const format of ['email', 'date']) assert.deepEqual(check(one({ fields: [{ name: 'title', type: 'string', format }] })), [], `format ${format}`);
  assert.deepEqual(check(one({ fields: [{ name: 'kind', type: 'string', values: ['a', 'b'] }] })), [], 'values');
  assert.notDeepEqual(check(one({ fields: [{ name: 'title', type: 'string', format: 'url' }] })), [], 'format is email or date only');
  // HOOK_NAMES.
  for (const h of HOOK_NAMES) assert.deepEqual(check(one({ hooks: [h] })), [], `hook ${h}`);
  assert.notDeepEqual(check(one({ hooks: ['onSave'] })), [], 'a hook that is not in HOOK_NAMES');
  assert.deepEqual(check(one({ actions: [{ name: 'archive', label: 'Archive' }] })), [], 'an action');
  // The check-name pattern.
  const steps = [{ action: 'navigate', description: 'open the app' }];
  assert.deepEqual(check({ ...plainSpec(), checks: [{ name: 'smoke_1', description: 'a check', steps }] }), [], 'a check');
  for (const name of ['Smoke', 'smoke-1', '1smoke', 'a'.repeat(42)]) assert.notDeepEqual(check({ ...plainSpec(), checks: [{ name, description: 'a check', steps }] }), [], `check name ${name}`);
  // The UI option ids.
  const { KIT_IDS, MOTION_LEVELS, THEME_IDS } = dist('http/ui-options.js');
  for (const kit of KIT_IDS) for (const theme of THEME_IDS) for (const motion of MOTION_LEVELS) assert.deepEqual(check({ ...plainSpec(), ui: { kit, theme, motion } }), [], `ui ${kit} ${theme} ${motion}`);
  for (const ui of [{ kit: 'bootstrap' }, { theme: 'neon' }, { motion: 'wild' }, { other: 1 }]) assert.notDeepEqual(check({ ...plainSpec(), ui }), [], `ui ${JSON.stringify(ui)}`);
});

// - [ ] With ajv (`new Ajv({ allowUnionTypes: true })`), every `targets/*/spec.json`, `examples/http/*.spec.json`,
//       `examples/business/*.spec.json` and every `src/fixtures/*.spec.json` that `validateHouseSpec` accepts
//       validates against it.
test('every shipped spec that validateHouseSpec accepts validates against HOUSE_SPEC_JSON_SCHEMA with ajv', () => {
  const check = houseValidator();
  const { validateHouseSpec, specShapeErrors } = dist('http/spec.js');
  const specs = shippedSpecs().filter((p) => /^(targets\/[^/]+\/spec\.json|examples\/(http|business)\/[^/]+\.spec\.json|src\/fixtures\/[^/]+\.spec\.json)$/.test(p));
  for (const t of ['booking', 'inventory', 'orders', 'projects']) assert.ok(specs.includes(`targets/${t}/spec.json`));
  let checked = 0;
  for (const p of specs) {
    const spec = readSpec(p);
    if (specShapeErrors(spec).length || validateHouseSpec(spec).length) continue;
    assert.deepEqual(check(spec), [], `${p} should validate against the house schema`);
    checked++;
  }
  assert.ok(checked >= specs.length - 2, `the shipped specs are valid; only ${checked} of ${specs.length} were checked`);
});

// - [ ] `API_SPEC_JSON_SCHEMA` is unchanged (its golden hash).
test('API_SPEC_JSON_SCHEMA is unchanged beside the new HOUSE_SPEC_JSON_SCHEMA', () => {
  const { API_SPEC_JSON_SCHEMA, HOUSE_SPEC_JSON_SCHEMA } = dist('http/spec.js');
  assert.equal(typeof HOUSE_SPEC_JSON_SCHEMA, 'object', 'HOUSE_SPEC_JSON_SCHEMA should be exported');
  assert.notEqual(HOUSE_SPEC_JSON_SCHEMA, API_SPEC_JSON_SCHEMA, 'a separate schema');
  const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
  assert.equal(hash(API_SPEC_JSON_SCHEMA), hash(baselineDist('http/spec.js').API_SPEC_JSON_SCHEMA), 'API_SPEC_JSON_SCHEMA as on main at the branch point');
  for (const key of ['checks', 'ui', 'auth', 'jobs', 'webhooks']) assert.ok(!(key in API_SPEC_JSON_SCHEMA.properties), `API_SPEC_JSON_SCHEMA has no ${key}`);
});
