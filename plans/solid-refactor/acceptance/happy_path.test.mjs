// Happy path (spec.md § Happy path).
// 1 runs the pipeline steps in-process against main at the branch point's CLI (helpers.mjs baseline), the gate
// recorded rather than run; 2 and 3 add a stand-in backend and use the registry-taking functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALL_FEATURES, FEATURE_SPECS, REPO, assertSameFiles, baselineCli, dist, out, plainSpec, putFiles, recorder, runCli,
  specFile, standInTarget, stoppedGateEnv, tail, tempDir, tree,
} from './helpers.mjs';

const P = () => dist('backend/pipeline.js');
const T = () => dist('backend/targets.js');

// 1. A maintainer runs `node dist/backend/build.js targets/orders/spec.json out/orders --ui orders --backend python`
//    → the CLI parses the arguments against `TARGETS`, finds the Python target, loads and validates the spec (shape,
//    the house validators, `specFeatures` against the target's `supports`), renders through the target (backend files
//    plus `renderUi`'s files composed by the target's `webHost`), validates checks, plans and applies the
//    regeneration, and runs the target's gate → the same lines, files and exit code as on `main`.
test('orders --ui orders --backend python: the steps in order give main\'s files and lines, and the Python gate\'s ok line', async () => {
  const { parseArgs, checkUiName, loadSpec, validate, render, vendorTarball, validateChecks, plan, apply, gate } = P();
  const specPath = join(REPO, 'targets', 'orders', 'spec.json');
  const outDir = join(tempDir(), 'orders');
  const a = parseArgs([specPath, outDir, '--ui', 'orders', '--backend', 'python'], T().TARGETS);
  assert.equal(a.ok, true);
  assert.equal(a.value.target, T().PYTHON_TARGET);
  assert.equal(checkUiName(a.value).ok, true);
  const l = loadSpec(specPath);
  const v = validate(l.value, a.value);
  assert.equal(v.ok, true, JSON.stringify(v));
  assert.deepEqual(dist('backend/target.js').capabilityErrors(v.value.model, a.value.target, { ui: true }, T().TARGETS), []);
  const r = render(v.value.spec, v.value.model, a.value);
  assert.equal(r.ok, true);
  const t = vendorTarball(v.value.spec, a.value);
  assert.equal(t.ok, true);
  const c = await validateChecks(r.value.files, v.value.spec, a.value, async () => { throw new Error('orders has no checks'); });
  assert.equal(c.ok, true);
  const p = plan(r.value.files, t.value, r.value.stubs, a.value);
  assert.equal(p.ok, true);
  const w = apply(p.value, r.value.stubs, a.value);
  assert.equal(w.ok, true);
  const saved = process.env.CODEGEN_PYTHON;
  process.env.CODEGEN_PYTHON = join(tempDir(), 'no-such-python');
  let g, rec;
  try {
    rec = recorder(() => ({ stdout: '3.13\n' }));
    g = gate(v.value.model, p.value.plan.notes, a.value, rec.runner);
  } finally {
    if (saved === undefined) delete process.env.CODEGEN_PYTHON; else process.env.CODEGEN_PYTHON = saved;
  }
  const n = v.value.model.resources.length;
  assert.deepEqual(g, { ok: true, value: { okLine: `ok: ${n} resources, UI "orders" built, Python backend, ruff and strict mypy clean, web and generated tests passed -> ${outDir}` } });
  assert.equal(rec.calls.at(-1).step, 'pytest');
  // main's CLI on the same arguments, its gate stopped at its first step: the same files and stub lines.
  const mainOut = join(tempDir(), 'orders');
  const m = await runCli([specPath, mainOut, '--ui', 'orders', '--backend', 'python'], { env: stoppedGateEnv(), cli: baselineCli() });
  assert.equal(m.status, 3, tail(out(m)));
  assert.equal(m.stdout, w.value.lines.map((x) => `${x}\n`).join(''), 'the same lines before the gate');
  assertSameFiles(tree(outDir), tree(mainOut), 'the files main writes');
  // And this checkout's CLI says and writes the same as main's.
  const nowOut = join(tempDir(), 'orders');
  const now = await runCli([specPath, nowOut, '--ui', 'orders', '--backend', 'python'], { env: stoppedGateEnv() });
  assert.equal(now.status, m.status);
  assert.equal(now.stdout, m.stdout);
  assertSameFiles(tree(nowOut), tree(mainOut), 'the files this checkout\'s CLI writes');
});

// 2. A maintainer adding a third backend adds `src/backend/<lang>/` with its renderers and a `target.ts`, and one line
//    in `src/backend/targets.ts` → `--backend <lang>` works, the usage line lists it, the layout check and regen know
//    its custom files and tool output, and specs it cannot render are refused with exit 2.
test('a third backend in the registry: --backend <lang> works, the usage line lists it, layout and regen know its files, and specs it cannot render are refused with exit 2', () => {
  const { parseArgs, loadSpec, validate, render, plan, apply } = P();
  const { checkLayout } = dist('backend/layout.js');
  const standIn = standInTarget({
    supports: ALL_FEATURES.filter((f) => !['auth', 'ui'].includes(f)),
    render: () => new Map([['main.cob', 'DISPLAY.\n']]),
    stubs: () => new Map([['cobol/notes_custom.cob', '* your code\n']]),
  });
  const targets = [...T().TARGETS, standIn];
  const outDir = join(tempDir(), 'app');
  const specPath = specFile(plainSpec());
  const a = parseArgs([specPath, outDir, '--backend', 'cobol'], targets);
  assert.equal(a.ok, true);
  assert.equal(a.value.target, standIn);
  assert.deepEqual(parseArgs([specPath], targets).stderr, ['usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python|cobol] [--force]']);
  const v = validate(loadSpec(specPath).value, a.value, targets);
  assert.equal(v.ok, true);
  const r = render(v.value.spec, v.value.model, a.value);
  assert.equal(r.ok, true);
  const p = plan(r.value.files, undefined, r.value.stubs, a.value, targets);
  assert.equal(p.ok, true);
  const w = apply(p.value, r.value.stubs, a.value, targets);
  assert.deepEqual(w, { ok: true, value: { lines: ['wrote stub: cobol/notes_custom.cob'] } });
  assert.equal(readFileSync(join(outDir, 'main.cob'), 'utf8'), 'DISPLAY.\n');
  putFiles(outDir, { '_build/cache.o': 'tool output', 'cobol/__cobcache__/x': 'tool output', 'cobol/notes_custom.cob': '* edited by the person\n' });
  assert.deepEqual(checkLayout(outDir, targets), [], 'its custom files and tool output are not layout problems');
  // Regenerating keeps the person's code.
  const again = plan(r.value.files, undefined, r.value.stubs, a.value, targets);
  assert.equal(again.ok, true);
  apply(again.value, r.value.stubs, a.value, targets);
  assert.equal(readFileSync(join(outDir, 'cobol/notes_custom.cob'), 'utf8'), '* edited by the person\n');
  assert.ok(!Object.keys(JSON.parse(readFileSync(join(outDir, '.codegen-manifest.json'), 'utf8')).files).includes('cobol/notes_custom.cob'));
  // A spec it cannot render is refused with exit 2.
  const refused = validate(FEATURE_SPECS.auth.spec, a.value, targets);
  assert.equal(refused.ok, false);
  assert.equal(refused.exit, 2);
  assert.equal(refused.stdout.length, 1);
  assert.ok(refused.stdout[0].startsWith('- ') && refused.stdout[0].includes('auth') && refused.stdout[0].includes(standIn.label), refused.stdout[0]);
});

// 3. A maintainer adding a spec feature adds one validator file and one `HOUSE_VALIDATORS` entry, and one
//    `SpecFeature` → every backend that does not list it in `supports` refuses specs using it.
test('every backend that does not list a feature in supports refuses specs using it', () => {
  const { capabilityErrors } = dist('backend/target.js');
  const { specFeatures, SPEC_FEATURES } = dist('model/features.js');
  const { TYPESCRIPT_TARGET } = T();
  const { buildApiModel } = dist('http/generate.js');
  for (const feature of SPEC_FEATURES) {
    const lacking = standInTarget({ supports: SPEC_FEATURES.filter((f) => f !== feature && f !== 'ui') });
    const spec = feature === 'ui' ? plainSpec() : FEATURE_SPECS[feature]?.spec;
    assert.ok(spec, `a spec using ${feature}`);
    const m = buildApiModel(spec);
    const ui = feature === 'ui';
    assert.ok(specFeatures(m, { ui }).includes(feature));
    const messages = capabilityErrors(m, lacking, { ui }, [TYPESCRIPT_TARGET, lacking]);
    assert.equal(messages.length, 1, `${feature}: one message; got ${JSON.stringify(messages)}`);
    assert.ok(messages[0].includes(feature), `${feature}: named; got ${messages[0]}`);
    assert.deepEqual(capabilityErrors(m, TYPESCRIPT_TARGET, { ui }, [TYPESCRIPT_TARGET, lacking]), [], `${feature}: TypeScript lists it`);
  }
});
