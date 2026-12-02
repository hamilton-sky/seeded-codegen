// Story 2: Each backend declares what it renders, checked before rendering
// Calls specFeatures (dist/model/features.js), capabilityErrors (dist/backend/target.js), the registry
// (dist/backend/targets.js), the pipeline's validate (dist/backend/pipeline.js) and the CLI dist/backend/build.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALL_FEATURES, FEATURE_SPECS, HELPDESK, HELPDESK_PYTHON_LINE, PYTHON_UNSUPPORTED, baselineCli, dist, lines, plainSpec,
  readSpec, runCli, specFile, standInTarget, tail, out, tempDir, REPO,
} from './helpers.mjs';

const model = (spec) => dist('http/generate.js').buildApiModel(spec);
const argsFor = (argv) => {
  const r = dist('backend/pipeline.js').parseArgs(argv, dist('backend/targets.js').TARGETS);
  assert.equal(r.ok, true, `parseArgs(${JSON.stringify(argv)}) should accept the arguments; got ${JSON.stringify(r)}`);
  return r.value;
};

// - [ ] The features a spec uses are derived from the model in one place, `specFeatures(model, { ui })`
//       (`dist/model/features.js`), from: `auth`, `hooks`, `actions`, `stateMachine`, `readOnly`, `computed`, `aggregates`,
//       `owner`, `permissions`, `jobs`, `webhooks`, `whileParent`, `ui`.
test('specFeatures(model, { ui }) derives each feature a spec uses, sorted and without duplicates', () => {
  const { specFeatures, SPEC_FEATURES } = dist('model/features.js');
  assert.deepEqual([...SPEC_FEATURES].sort(), ALL_FEATURES, 'SPEC_FEATURES should be the thirteen features Story 2 names');
  assert.deepEqual(specFeatures(model(plainSpec()), { ui: false }), [], 'a spec using no feature uses none');
  assert.deepEqual(specFeatures(model(plainSpec())), [], 'without options, ui is not used');
  assert.deepEqual(specFeatures(model(plainSpec()), { ui: true }), ['ui'], 'with { ui: true } the spec uses ui');
  for (const [feature, { spec, features }] of Object.entries(FEATURE_SPECS)) {
    assert.deepEqual(specFeatures(model(spec), { ui: false }), features, `a spec using ${feature}`);
    assert.deepEqual(specFeatures(model(spec), { ui: true }), [...features, 'ui'].sort(), `a spec using ${feature}, with ui`);
  }
  const helpdesk = specFeatures(model(readSpec(HELPDESK)), { ui: true });
  assert.deepEqual(helpdesk, [...helpdesk].sort(), 'sorted');
  assert.equal(new Set(helpdesk).size, helpdesk.length, 'no duplicates');
  for (const f of ['aggregates', 'auth', 'computed', 'jobs', 'owner', 'permissions', 'readOnly', 'stateMachine', 'ui', 'webhooks', 'whileParent'])
    assert.ok(helpdesk.includes(f), `helpdesk uses ${f}; got ${JSON.stringify(helpdesk)}`);
});

// - [ ] Each registered target declares `supports`. The TypeScript target supports every feature; the Python target
//       supports all but `auth`, `owner`, `permissions`, `jobs` and `webhooks`, so its refusals are exactly today's.
test('the TypeScript target supports every feature; the Python target all but auth, owner, permissions, jobs and webhooks', () => {
  const { TARGETS, TYPESCRIPT_TARGET, PYTHON_TARGET } = dist('backend/targets.js');
  for (const t of TARGETS) assert.ok(t.supports instanceof Set, `${t.id} should declare supports as a set`);
  assert.deepEqual([...TYPESCRIPT_TARGET.supports].sort(), ALL_FEATURES);
  assert.deepEqual([...PYTHON_TARGET.supports].sort(), ALL_FEATURES.filter((f) => !PYTHON_UNSUPPORTED.includes(f)));
  // Its refusals are exactly today's: the business rules today's Python backend renders are still rendered.
  const { PYTHON_FEATURES } = dist('backend/python/render.js');
  for (const f of PYTHON_FEATURES) assert.ok(PYTHON_TARGET.supports.has(f), `Python renders ${f} today`);
});

// - [ ] `node dist/backend/build.js examples/business/helpdesk.spec.json <out> --backend python` exits 2, writes
//       nothing, and prints exactly this one line (today's): `- The Python backend does not render auth, jobs, owner,
//       permissions and webhooks yet (it renders aggregates, computed, readOnly, stateMachine and whileParent): build
//       this spec with --backend typescript, or take those out of the spec.`
test('build --backend python on helpdesk exits 2, writes nothing and prints today\'s one line, which is capabilityErrors\' message', async () => {
  const { capabilityErrors } = dist('backend/target.js');
  const { TARGETS, PYTHON_TARGET } = dist('backend/targets.js');
  const outDir = join(tempDir(), 'app');
  const r = await runCli([HELPDESK, outDir, '--backend', 'python']);
  assert.equal(r.status, 2, tail(out(r)));
  assert.equal(r.stdout, `${HELPDESK_PYTHON_LINE}\n`, 'exactly the one line');
  assert.equal(r.stderr, '');
  assert.equal(existsSync(outDir), false, 'nothing written');
  const base = await runCli([HELPDESK, join(tempDir(), 'app'), '--backend', 'python'], { cli: baselineCli() });
  assert.equal(r.stdout, base.stdout, 'the same line as main at the branch point');
  assert.deepEqual(capabilityErrors(model(readSpec(HELPDESK)), PYTHON_TARGET, { ui: false }, TARGETS), [HELPDESK_PYTHON_LINE.slice(2)],
    'the line is capabilityErrors\' one message with "- " before it');
});

// - [ ] The check is one function, `capabilityErrors(model, target, { ui }, targets)` (`dist/backend/target.js`):
//       `(model: ApiModel, target: BackendTarget, options: { ui: boolean }, targets: readonly BackendTarget[]) =>
//       string[]`, the messages without the `- `, `[]` when `target.supports` covers `specFeatures(model, options)`.
//       `validate` (Story 4) calls it with the target the arguments chose and the registry.
test('capabilityErrors is [] when the target supports every feature the spec uses, and validate calls it with the chosen target and the registry', () => {
  const { capabilityErrors } = dist('backend/target.js');
  const { TARGETS, TYPESCRIPT_TARGET, PYTHON_TARGET } = dist('backend/targets.js');
  const { validate } = dist('backend/pipeline.js');
  for (const [feature, { spec }] of Object.entries(FEATURE_SPECS)) {
    for (const ui of [false, true]) {
      assert.deepEqual(capabilityErrors(model(spec), TYPESCRIPT_TARGET, { ui }, TARGETS), [], `TypeScript renders ${feature} (ui ${ui})`);
      const py = capabilityErrors(model(spec), PYTHON_TARGET, { ui }, TARGETS);
      if (FEATURE_SPECS[feature].features.some((f) => PYTHON_UNSUPPORTED.includes(f))) {
        assert.equal(py.length, 1, `Python refuses ${feature} with one message; got ${JSON.stringify(py)}`);
        assert.ok(!py[0].startsWith('- '), 'the message has no "- "');
      } else assert.deepEqual(py, [], `Python renders ${feature} (ui ${ui})`);
    }
  }
  const spec = readSpec(HELPDESK);
  const specPath = join(REPO, HELPDESK);
  const py = validate(spec, argsFor([specPath, join(tempDir(), 'app'), '--backend', 'python']), TARGETS);
  assert.deepEqual(py, { ok: false, exit: 2, stdout: [HELPDESK_PYTHON_LINE], stderr: [] });
  const ts = validate(spec, argsFor([specPath, join(tempDir(), 'app')]), TARGETS);
  assert.equal(ts.ok, true, `TypeScript renders helpdesk; got ${JSON.stringify(ts)}`);
});

// - [ ] A stand-in target (an object implementing `BackendTarget`) whose `supports` lacks a feature the spec uses gets
//       one message from `capabilityErrors`, naming the features, the stand-in's `label` and the first target in
//       `targets` that renders them all; `validate(spec, { ...args, target: standIn }, [TYPESCRIPT_TARGET, standIn])` fails with exit 2
//       and that line as `- <message>` on stdout.
test('a stand-in target lacking features gets one message naming them, its label and the first target that renders them all; validate fails with exit 2 and that line', () => {
  const { capabilityErrors } = dist('backend/target.js');
  const { TYPESCRIPT_TARGET, PYTHON_TARGET } = dist('backend/targets.js');
  const { validate } = dist('backend/pipeline.js');
  const standIn = standInTarget({ supports: ALL_FEATURES.filter((f) => !['hooks', 'actions', 'ui'].includes(f)) });
  const spec = { resources: [{ ...plainSpec().resources[0], hooks: ['beforeCreate'], actions: [{ name: 'archive' }] }] };
  const messages = capabilityErrors(model(spec), standIn, { ui: false }, [TYPESCRIPT_TARGET, standIn]);
  assert.equal(messages.length, 1, `one message; got ${JSON.stringify(messages)}`);
  const [m] = messages;
  assert.equal(lines(m).length, 1, 'one line');
  for (const word of ['hooks', 'actions', standIn.label, 'typescript']) assert.ok(m.includes(word), `the message should name ${word}; got: ${m}`);
  // The first target in `targets` that renders them all: Python renders hooks and actions.
  const first = capabilityErrors(model(spec), standIn, { ui: false }, [standIn, PYTHON_TARGET, TYPESCRIPT_TARGET]);
  assert.equal(first.length, 1);
  assert.ok(first[0].includes('python') && !first[0].includes('typescript'), `the first target that renders them all is python here; got: ${first[0]}`);
  const only = capabilityErrors(model(FEATURE_SPECS.hooks.spec), standIn, { ui: false }, [TYPESCRIPT_TARGET, standIn]);
  assert.equal(only.length, 1);
  assert.ok(only[0].includes('hooks') && only[0].includes(standIn.label), `the missing feature and the label are named; got: ${only[0]}`);
  assert.deepEqual(capabilityErrors(model(plainSpec()), standIn, { ui: false }, [TYPESCRIPT_TARGET, standIn]), [], 'a spec it can render gets no message');

  const specPath = specFile(spec);
  const args = dist('backend/pipeline.js').parseArgs([specPath, join(tempDir(), 'app')], [TYPESCRIPT_TARGET, standIn]).value;
  const r = validate(spec, { ...args, target: standIn }, [TYPESCRIPT_TARGET, standIn]);
  assert.deepEqual(r, { ok: false, exit: 2, stdout: [`- ${m}`], stderr: [] });
});
