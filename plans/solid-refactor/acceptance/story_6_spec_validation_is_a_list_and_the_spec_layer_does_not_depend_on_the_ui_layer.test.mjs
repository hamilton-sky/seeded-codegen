// Story 6: Spec validation is a list, and the spec layer does not depend on the UI layer
// Calls HOUSE_VALIDATORS, RESOURCE_VALIDATORS and validateHouseSpec (dist/http/spec.js), the UI options
// (dist/http/ui-options.js, dist/web/kits.js, dist/web/themes.js), and reads src/http/spec.ts for its imports.
// "Today" is main at the branch point (helpers.mjs baseline).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, relative } from 'node:path';
import { REPO, baselineDist, dist, importsInto, plainSpec, readSpec, res, shippedSpecs } from './helpers.mjs';

const OPS = ['create', 'list', 'get', 'update', 'delete'];

/** Specs that trip every kind of house check, alone and together, across several resources. */
function corpus() {
  const r = (name, path, extra = {}) => res({ name, path, fields: [{ name: 'title', type: 'string' }], operations: OPS, ...extra });
  const badFields = [{ name: 'title', type: 'string' }, { name: 'due', type: 'string', format: 'date', default: 'tomorrow' }, { name: 'kind', type: 'string', values: ['a', 'a'] }];
  return [
    plainSpec(),
    { resources: [r('Alpha', 'alphas', { fields: badFields, hooks: ['onSave', 'beforeCreate', 'beforeCreate'] }), r('Beta', 'betas', { fields: badFields, actions: [{ name: 'Bad Name' }, { name: 'ok' }, { name: 'ok' }] })] },
    { resources: [r('Alpha', 'alphas', { hooks: 'beforeCreate', actions: {} }), r('Beta', 'betas', { fields: badFields, hooks: [7] })] },
    { resources: [r('Alpha', 'alphas', { operations: ['create', 'list'], hooks: ['beforeUpdate', 'beforeDelete'] })], checks: [{ name: 'Bad', description: '', steps: [] }, 'x'] },
    { resources: [r('Alpha', 'alphas')], checks: 'nope', ui: { kit: 'bootstrap', theme: 'neon', motion: 'wild', extra: 1 } },
    { resources: [r('Alpha', 'alphas')], ui: 'dark' },
    { resources: [r('Alpha', 'alphas', { stateMachine: { field: 'missing', transitions: [] } })], auth: { roles: [] }, jobs: [{ name: 'x', every: 'never' }] },
    ...shippedSpecs().map((p) => readSpec(p)).filter((s) => Array.isArray(s.resources)),
  ];
}

// - [ ] `HOUSE_VALIDATORS` (`dist/http/spec.js`) is a list of `(spec: ApiSpec) => string[]` functions whose names,
//       in order, are `validateApiSpec`, `businessErrors`, `resourceOptionErrors`, `checkErrors`, `uiOptionErrors`;
//       `validateHouseSpec(spec)` is their messages concatenated in that order.
test('HOUSE_VALIDATORS is validateApiSpec, businessErrors, resourceOptionErrors, checkErrors, uiOptionErrors; validateHouseSpec concatenates their messages', () => {
  const { HOUSE_VALIDATORS, validateHouseSpec } = dist('http/spec.js');
  assert.ok(Array.isArray(HOUSE_VALIDATORS), 'HOUSE_VALIDATORS should be a list');
  assert.deepEqual(HOUSE_VALIDATORS.map((v) => v.name), ['validateApiSpec', 'businessErrors', 'resourceOptionErrors', 'checkErrors', 'uiOptionErrors']);
  for (const spec of corpus()) {
    assert.deepEqual(validateHouseSpec(spec), HOUSE_VALIDATORS.flatMap((v) => v(spec)), JSON.stringify(spec).slice(0, 200));
  }
});

// - [ ] `resourceOptionErrors` runs `RESOURCE_VALIDATORS` (`dist/http/spec.js`), `(resource: Resource, spec: ApiSpec)
//       => string[]` functions named `fieldOptionErrors` and `hookAndActionErrors`, for each resource in turn.
test('resourceOptionErrors runs RESOURCE_VALIDATORS (fieldOptionErrors, hookAndActionErrors) for each resource in turn', () => {
  const { HOUSE_VALIDATORS, RESOURCE_VALIDATORS } = dist('http/spec.js');
  assert.ok(Array.isArray(RESOURCE_VALIDATORS), 'RESOURCE_VALIDATORS should be a list');
  assert.deepEqual(RESOURCE_VALIDATORS.map((v) => v.name), ['fieldOptionErrors', 'hookAndActionErrors']);
  const resourceOptionErrors = HOUSE_VALIDATORS.find((v) => v.name === 'resourceOptionErrors');
  for (const spec of corpus()) {
    assert.deepEqual(resourceOptionErrors(spec), spec.resources.flatMap((r) => RESOURCE_VALIDATORS.flatMap((v) => v(r, spec))), JSON.stringify(spec).slice(0, 200));
  }
});

// - [ ] `validateHouseSpec(spec)` returns the same messages in the same order as today for every input, the
//       per-resource interleaving of field-option and hook/action messages included.
test('validateHouseSpec returns today\'s messages in today\'s order, interleaved per resource, through the validator list', () => {
  const { validateHouseSpec, HOUSE_VALIDATORS } = dist('http/spec.js');
  const today = baselineDist('http/spec.js').validateHouseSpec;
  assert.ok(Array.isArray(HOUSE_VALIDATORS), 'dist/http/spec.js should export HOUSE_VALIDATORS');
  for (const spec of corpus()) {
    const now = validateHouseSpec(spec);
    assert.deepEqual(now, today(spec), JSON.stringify(spec).slice(0, 200));
    assert.deepEqual(now, HOUSE_VALIDATORS.flatMap((v) => v(spec)));
  }
});

// - [ ] `src/http/spec.ts` imports nothing from `src/web/`; the UI option types, ids and `uiOptionErrors` live on the
//       spec side, and `src/web/kits.ts` imports (and re-exports) them.
test('src/http/spec.ts imports nothing from src/web/; the UI options live in src/http/ui-options.ts, which src/web/kits.ts re-exports', () => {
  const spec = join(REPO, 'src', 'http', 'spec.ts');
  assert.deepEqual(importsInto(spec, join(REPO, 'src', 'web')), [], `${relative(REPO, spec)} should import nothing from src/web/`);
  const options = dist('http/ui-options.js');
  const kits = dist('web/kits.js');
  for (const name of ['KIT_IDS', 'MOTION_LEVELS', 'THEME_IDS', 'DEFAULT_UI', 'uiOptions', 'uiOptionErrors']) {
    assert.notEqual(options[name], undefined, `dist/http/ui-options.js should export ${name}`);
  }
  for (const name of ['KIT_IDS', 'MOTION_LEVELS', 'DEFAULT_UI', 'uiOptions', 'uiOptionErrors']) assert.equal(kits[name], options[name], `dist/web/kits.js should re-export ${name} from the spec side`);
  const before = baselineDist('web/kits.js');
  assert.deepEqual(options.KIT_IDS, before.KIT_IDS);
  assert.deepEqual(options.MOTION_LEVELS, before.MOTION_LEVELS);
  assert.deepEqual(options.DEFAULT_UI, before.DEFAULT_UI);
  assert.deepEqual(options.THEME_IDS, dist('web/themes.js').THEMES.map((t) => t.id), 'THEME_IDS are THEMES\' ids, in order');
  for (const ui of [undefined, {}, { kit: 'mui' }, { theme: 'ocean', motion: 'none' }]) assert.deepEqual(options.uiOptions(ui), before.uiOptions(ui));
});

// - [ ] `ui.kit`, `ui.theme` and `ui.motion` errors read exactly as today (theme ids in the same order).
test('ui.kit, ui.theme and ui.motion errors read exactly as today, from the spec side\'s uiOptionErrors', () => {
  const { uiOptionErrors, THEME_IDS } = dist('http/ui-options.js');
  const { validateHouseSpec } = dist('http/spec.js');
  const today = baselineDist('web/kits.js').uiOptionErrors;
  const cases = [undefined, null, 'dark', [], {}, { kit: 'bootstrap' }, { theme: 'neon' }, { theme: 7 }, { motion: 'wild' }, { other: true },
    { kit: 'mui', theme: 'paper', motion: 'full' }, { kit: 'x', theme: 'y', motion: 'z', w: 1 }];
  for (const ui of cases) {
    assert.deepEqual(uiOptionErrors(ui), today(ui), JSON.stringify(ui));
    const spec = { ...plainSpec(), ...(ui === undefined ? {} : { ui }) };
    assert.deepEqual(validateHouseSpec(spec), baselineDist('http/spec.js').validateHouseSpec(spec));
  }
  assert.deepEqual(uiOptionErrors({ kit: 'bootstrap' }), ['ui.kit must be one of panel-frame-ui, shadcn, mui.']);
  assert.deepEqual(uiOptionErrors({ theme: 'neon' }), [`ui.theme must be one of ${THEME_IDS.join(', ')}.`]);
  assert.deepEqual(uiOptionErrors({ motion: 'wild' }), ['ui.motion must be one of none, subtle, full.']);
});
