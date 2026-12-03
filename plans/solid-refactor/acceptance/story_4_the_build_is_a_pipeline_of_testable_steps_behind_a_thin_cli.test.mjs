// Story 4: The build is a pipeline of testable steps behind a thin CLI
// Calls the steps dist/backend/pipeline.js exports, in-process (no node spawned for them), and compares what they
// return with what main at the branch point renders and prints (helpers.mjs baseline), and with the CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  REPO, USAGE, assertSameFiles, baselineDist, dist, guarded, lines, listFiles, out, plainSpec, printed, putFiles,
  readSpec, recorder, runCli, specFile, standInTarget, stoppedGateEnv, tail, tempDir, tree,
} from './helpers.mjs';

const P = () => dist('backend/pipeline.js');
const T = () => dist('backend/targets.js');
const HOOKS = 'src/fixtures/hooks.spec.json';
const CHECKS = 'src/fixtures/checks.spec.json';

/** The steps up to and including render, for a spec on disk and the CLI arguments after it. */
function through(specRel, extra = [], outDir = join(tempDir(), 'app')) {
  const { parseArgs, checkUiName, loadSpec, validate, render } = P();
  const specPath = join(REPO, specRel);
  const a = parseArgs([specPath, outDir, ...extra]);
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(checkUiName(a.value).ok, true);
  const l = loadSpec(specPath);
  assert.equal(l.ok, true, JSON.stringify(l));
  const v = validate(l.value, a.value);
  assert.equal(v.ok, true, JSON.stringify(v));
  const r = render(v.value.spec, v.value.model, a.value);
  assert.equal(r.ok, true, JSON.stringify(r));
  return { args: a.value, spec: v.value.spec, model: v.value.model, ...r.value };
}

// - [ ] Every step returns `Step<T> = { ok: true; value: T } | { ok: false; exit: 1 | 2 | 3 | 4; stdout: string[];
//       stderr: string[] }`, where `exit` is today's exit code for that failure (1 usage, 2 spec, 3 gate, 4 regen) and
//       `stdout`/`stderr` are the exact lines today's CLI prints for it. No step calls `process.exit` or prints.
test('no step calls process.exit or prints; each failure is a Step with today\'s exit code and lines', async () => {
  const { parseArgs, checkUiName, loadSpec, validate, render, vendorTarball, validateChecks, plan, apply, gate } = P();
  const outDir = join(tempDir(), 'app');
  const failures = [];
  const step = async (name, fn) => {
    const g = await guarded(fn);
    assert.equal(g.error, undefined, `${name} should return, not throw: ${g.error}`);
    assert.deepEqual(g.exits, [], `${name} should not call process.exit`);
    assert.deepEqual(g.prints, [], `${name} should not print`);
    failures.push([name, g.value]);
    return g.value;
  };
  const args = parseArgs([join(REPO, HOOKS), outDir]).value;
  await step('parseArgs', () => parseArgs([]));
  await step('checkUiName', () => checkUiName({ ...args, ui: 'Bad Name' }));
  await step('loadSpec', () => loadSpec(join(tempDir(), 'missing.spec.json')));
  await step('validate', () => validate({ resources: 'no' }, args));
  const pyArgs = parseArgs([join(REPO, HOOKS), outDir, '--backend', 'python']).value;
  const bad = { resources: [{ ...plainSpec().resources[0], name: 'ThingCustom', path: 'things' }] };
  await step('render', () => render(bad, dist('http/generate.js').buildApiModel(bad), pyArgs));
  const saved = process.env.PFU_TARBALL;
  process.env.PFU_TARBALL = join(tempDir(), 'missing.tgz');
  try {
    await step('vendorTarball', () => vendorTarball(plainSpec(), { ...args, ui: 'app' }));
  } finally {
    if (saved === undefined) delete process.env.PFU_TARBALL; else process.env.PFU_TARBALL = saved;
  }
  const checked = through(CHECKS, ['--ui', 'app']);
  await step('validateChecks', () => validateChecks(checked.files, checked.spec, checked.args, async () => { throw new Error('the stepper cannot be run'); }));
  putFiles(outDir, { 'package.json': 'hand-written\n' });
  const hooks = through(HOOKS, [], outDir);
  await step('plan', () => plan(hooks.files, undefined, hooks.stubs, hooks.args));
  await step('gate', () => gate(hooks.model, [], hooks.args, recorder(() => ({ status: 1 })).runner));
  const fresh = through(HOOKS);
  const planned = plan(fresh.files, undefined, fresh.stubs, fresh.args);
  assert.equal(planned.ok, true, JSON.stringify(planned));
  putFiles(fresh.args.outDir, { [planned.value.plan.write[0]]: 'written after the plan\n' });
  await step('apply', () => apply(planned.value, fresh.stubs, fresh.args));
  const want = { parseArgs: 1, checkUiName: 2, loadSpec: 2, validate: 2, render: 2, vendorTarball: 2, validateChecks: 3, plan: 4, gate: 3, apply: 4 };
  for (const [name, r] of failures) {
    assert.equal(r.ok, false, `${name} should fail`);
    assert.equal(r.exit, want[name], `${name}'s exit code`);
    assert.ok(Array.isArray(r.stdout) && Array.isArray(r.stderr), `${name} returns stdout and stderr lines`);
    assert.deepEqual(Object.keys(r).sort(), ['exit', 'ok', 'stderr', 'stdout'], `${name}'s failure is a Step`);
  }
});

// - [ ] `parseArgs(argv: string[], targets: readonly BackendTarget[] = TARGETS): Step<BuildArgs>`, with
//       `BuildArgs = { specPath: string; outDir: string /* resolved */; ui?: string; target: BackendTarget; force:
//       boolean }` (the default target when `--backend` is absent);
test('parseArgs returns BuildArgs (outDir resolved, the default target without --backend), or exit 1 with today\'s usage line', () => {
  const { parseArgs } = P();
  const { TYPESCRIPT_TARGET, PYTHON_TARGET } = T();
  const a = parseArgs(['spec.json', 'out/app']);
  assert.equal(a.ok, true);
  assert.equal(a.value.specPath, 'spec.json');
  assert.equal(a.value.outDir, resolve('out/app'));
  assert.equal(a.value.ui, undefined);
  assert.equal(a.value.target, TYPESCRIPT_TARGET);
  assert.equal(a.value.force, false);
  const b = parseArgs(['spec.json', '/tmp/x', '--force', '--backend', 'python', '--ui', 'shop']);
  assert.equal(b.ok, true);
  assert.equal(b.value.outDir, '/tmp/x');
  assert.equal(b.value.ui, 'shop');
  assert.equal(b.value.target, PYTHON_TARGET);
  assert.equal(b.value.force, true);
  const usage = { ok: false, exit: 1, stdout: [], stderr: [USAGE] };
  for (const argv of [[], ['spec.json'], ['--ui', 'x'], ['spec.json', '--force'], ['spec.json', 'out', '--force', '--force'], ['spec.json', 'out', '--ui'],
    ['spec.json', 'out', '--ui', 'a', '--ui', 'b'], ['spec.json', 'out', '--backend', 'ruby'], ['spec.json', 'out', '--backend', 'python', '--backend', 'python'],
    ['spec.json', 'out', '--verbose'], ['spec.json', 'out', 'extra']]) {
    assert.deepEqual(parseArgs(argv), usage, `parseArgs(${JSON.stringify(argv)})`);
  }
});

// - [ ] `checkUiName(args: BuildArgs): Step<void>` (`uiNameErrors`, before the spec is read, as today);
test('checkUiName passes without --ui or with a good name, and fails with exit 2 and today\'s "- " lines', () => {
  const { parseArgs, checkUiName } = P();
  const { uiNameErrors } = baselineDist('web/render.js');
  const args = parseArgs([join(tempDir(), 'missing.spec.json'), join(tempDir(), 'app')]).value;
  assert.equal(checkUiName(args).ok, true);
  assert.equal(checkUiName({ ...args, ui: 'shop' }).ok, true);
  for (const name of ['Shop', 'shared', 'http', '1x']) {
    assert.deepEqual(checkUiName({ ...args, ui: name }), { ok: false, exit: 2, stdout: uiNameErrors(name).map((e) => `- ${e}`), stderr: [] }, name);
  }
});

// - [ ] `loadSpec(specPath: string): Step<unknown>` (the parsed JSON);
test('loadSpec returns the parsed JSON, or exit 2 with today\'s "- The spec is not valid JSON: ..." line', () => {
  const { loadSpec } = P();
  const ok = loadSpec(join(REPO, HOOKS));
  assert.deepEqual(ok, { ok: true, value: readSpec(HOOKS) });
  const broken = join(tempDir(), 'broken.spec.json');
  writeFileSync(broken, '{ "resources": [');
  const message = (path) => { try { JSON.parse(readFileSync(path, 'utf8')); } catch (e) { return e.message; } };
  assert.deepEqual(loadSpec(broken), { ok: false, exit: 2, stdout: [`- The spec is not valid JSON: ${message(broken)}`], stderr: [] });
  const missing = join(tempDir(), 'missing.spec.json');
  assert.deepEqual(loadSpec(missing), { ok: false, exit: 2, stdout: [`- The spec is not valid JSON: ${message(missing)}`], stderr: [] });
});

// - [ ] `validate(spec: unknown, args: BuildArgs, targets: readonly BackendTarget[] = TARGETS): Step<{ spec: ApiSpec;
//       model: ApiModel }>` (shape, `validateHouseSpec`, `buildApiModel`, `uiSpecErrors` with `--ui`, then
//       `capabilityErrors` for `args.target`);
test('validate checks the shape, the house validators, uiSpecErrors with --ui and then the target\'s capabilities, in that order', () => {
  const { parseArgs, validate } = P();
  const { validateHouseSpec, specShapeErrors } = baselineDist('http/spec.js');
  const { buildApiModel } = dist('http/generate.js');
  const args = parseArgs([join(tempDir(), 's.spec.json'), join(tempDir(), 'app')]).value;
  const fail2 = (msgs) => ({ ok: false, exit: 2, stdout: msgs.map((m) => `- ${m}`), stderr: [] });
  for (const shape of [null, [], { resources: 'x' }, { resources: [{ name: 1 }] }]) assert.deepEqual(validate(shape, args), fail2(specShapeErrors(shape)), JSON.stringify(shape));
  const house = { resources: [{ ...plainSpec().resources[0], hooks: ['onSave'], fields: [{ name: 'title', type: 'string', values: ['a'] }] }], ui: { theme: 'nope' } };
  assert.ok(validateHouseSpec(house).length >= 2);
  assert.deepEqual(validate(house, args), fail2(validateHouseSpec(house)));
  const atUi = { resources: [{ ...plainSpec().resources[0], name: 'Page', path: 'ui' }] };
  assert.equal(validate(atUi, args).ok, true, 'path "ui" is fine without --ui');
  assert.deepEqual(validate(atUi, { ...args, ui: 'app' }), fail2(['Page: path "ui" is where --ui serves the UI; choose another path.']));
  // uiSpecErrors come before the capability check.
  const pyUi = { ...args, ui: 'app', target: T().PYTHON_TARGET };
  const both = { auth: { roles: ['admin'] }, resources: atUi.resources };
  assert.deepEqual(validate(both, pyUi), fail2(['Page: path "ui" is where --ui serves the UI; choose another path.']));
  // A house error comes before the capability check.
  const helpdeskBroken = { ...readSpec('examples/business/helpdesk.spec.json'), ui: { kit: 'bootstrap' } };
  assert.deepEqual(validate(helpdeskBroken, { ...args, target: T().PYTHON_TARGET }), fail2(validateHouseSpec(helpdeskBroken)));
  const good = readSpec(HOOKS);
  const v = validate(good, args);
  assert.equal(v.ok, true);
  assert.deepEqual(v.value.spec, good);
  assert.deepEqual(v.value.model, buildApiModel(good));
});

// - [ ] `render(spec: ApiSpec, model: ApiModel, args: BuildArgs): Step<{ files: Map<string, string>; stubs:
//       Map<string, string> }>` (the target's `render` and `stubs`; a thrown error is exit 2; rendering twice must
//       agree, else it throws `rendering is not deterministic` as today);
test('render returns today\'s files and stubs for each target, with and without --ui; a thrown error is exit 2; a non-deterministic render throws', () => {
  const { render } = P();
  const { buildApiModel } = baselineDist('http/generate.js');
  const { renderBackend } = baselineDist('backend/render.js');
  const { renderWeb } = baselineDist('web/render.js');
  const { renderCustomStubs } = baselineDist('backend/render-custom.js');
  const { renderPythonBackend } = baselineDist('backend/python/render.js');
  const { renderPythonCustomStubs } = baselineDist('backend/python/render-custom.js');
  for (const rel of [HOOKS, 'targets/orders/spec.json']) {
    const spec = readSpec(rel);
    const model = buildApiModel(spec);
    const ts = through(rel);
    assertSameFiles(ts.files, renderBackend(model), `${rel}: TypeScript files`);
    assertSameFiles(ts.stubs, renderCustomStubs(model), `${rel}: TypeScript stubs`);
    const tsUi = through(rel, ['--ui', 'shop']);
    const want = renderBackend(model);
    for (const [p, t] of renderWeb(model, 'shop', spec.checks, spec.ui)) want.set(p, t);
    assertSameFiles(tsUi.files, want, `${rel}: TypeScript --ui files`);
    const py = through(rel, ['--backend', 'python']);
    assertSameFiles(py.files, renderPythonBackend(model, { checks: spec.checks, uiOptions: spec.ui }), `${rel}: Python files`);
    assertSameFiles(py.stubs, renderPythonCustomStubs(model), `${rel}: Python stubs`);
    const pyUi = through(rel, ['--backend', 'python', '--ui', 'shop']);
    assertSameFiles(pyUi.files, renderPythonBackend(model, { ui: 'shop', checks: spec.checks, uiOptions: spec.ui }), `${rel}: Python --ui files`);
  }
  const args = P().parseArgs([join(REPO, HOOKS), join(tempDir(), 'app')]).value;
  const spec = plainSpec();
  const model = dist('http/generate.js').buildApiModel(spec);
  const throwing = standInTarget({ render: () => { throw new Error('cannot render this'); } });
  assert.deepEqual(render(spec, model, { ...args, target: throwing }), { ok: false, exit: 2, stdout: ['- cannot render this'], stderr: [] });
  let n = 0;
  const flaky = standInTarget({ render: () => new Map([['main.cob', `run ${n++}\n`]]) });
  assert.throws(() => render(spec, model, { ...args, target: flaky }), /rendering is not deterministic/);
});

// - [ ] `vendorTarball(spec: ApiSpec, args: BuildArgs): Step<Buffer | undefined>` (the kit tarball, read and checked);
test('vendorTarball reads and checks the kit tarball with --ui and a kit that ships one; a bad tarball is exit 2', () => {
  const { parseArgs, vendorTarball } = P();
  const { REPO_PFU_TARBALL, readPfuTarball } = dist('web/vendor.js');
  const args = parseArgs([join(REPO, HOOKS), join(tempDir(), 'app')]).value;
  const saved = process.env.PFU_TARBALL;
  delete process.env.PFU_TARBALL;
  try {
    assert.deepEqual(vendorTarball(plainSpec(), args), { ok: true, value: undefined }, 'no --ui: no tarball');
    const pfu = vendorTarball(plainSpec(), { ...args, ui: 'app' });
    assert.equal(pfu.ok, true);
    assert.ok(Buffer.isBuffer(pfu.value) && pfu.value.equals(readFileSync(REPO_PFU_TARBALL)), 'the repo\'s tarball');
    assert.deepEqual(vendorTarball({ ...plainSpec(), ui: { kit: 'shadcn' } }, { ...args, ui: 'app' }), { ok: true, value: undefined }, 'shadcn ships none');
    const bad = join(tempDir(), 'bad.tgz');
    writeFileSync(bad, 'not the tarball');
    process.env.PFU_TARBALL = bad;
    assert.deepEqual(vendorTarball(plainSpec(), { ...args, ui: 'app' }), { ok: false, exit: 2, stdout: [`- ${readPfuTarball(bad).error}`], stderr: [] });
  } finally {
    if (saved === undefined) delete process.env.PFU_TARBALL; else process.env.PFU_TARBALL = saved;
  }
});

// - [ ] `validateChecks(files: ReadonlyMap<string, string>, spec: ApiSpec, args: BuildArgs, validateWorkflows?:
//       ValidateWorkflows): Promise<Step<void>>` (checks without `--ui`, then the stepper; `ValidateWorkflows` is the
//       type of `validateWorkflows` in `src/web/stepper-tools.ts`, the default);
test('validateChecks: no checks pass; checks without --ui are exit 2; the stepper\'s issues are today\'s "- checks[i]" lines; a stepper that cannot run is exit 3', async () => {
  const { validateChecks } = P();
  const plain = through(HOOKS);
  const never = async () => { throw new Error('the stepper should not be asked'); };
  assert.deepEqual(await validateChecks(plain.files, plain.spec, plain.args, never), { ok: true, value: undefined });
  const noUi = through(CHECKS);
  assert.deepEqual(await validateChecks(noUi.files, noUi.spec, noUi.args, never), {
    ok: false, exit: 2, stderr: [],
    stdout: ['- checks: the spec has checks, which are written into the app\'s stepper site as workflows; build with --ui <name>, or leave checks out.'],
  });
  const ui = through(CHECKS, ['--ui', 'shop']);
  let asked;
  const reporting = async (o) => {
    asked = { ...o, existed: o.workflows.map((w) => existsSync(w)) };
    return { reports: [{ path: o.workflows[0], ok: false, warnings: [], errors: [
      { path: 'steps[0].extra.titel', code: 'unknown_param', message: 'no param titel', severity: 'error', fix: 'use title', did_you_mean: ['title'] },
      { path: 'steps[0].extra.title', code: 'missing_param', message: 'title is required', severity: 'error' },
      { path: '', code: 'bad_block', message: 'no such block', severity: 'error', see: 'blocks' },
    ] }] };
  };
  const r = await validateChecks(ui.files, ui.spec, ui.args, reporting);
  assert.deepEqual(r, { ok: false, exit: 2, stderr: [], stdout: [
    '- checks[0] "smoke": steps[0].extra.titel unknown_param: no param titel; fix: use title',
    '- checks[0] "smoke": bad_block: no such block; see book blocks',
  ] });
  assert.deepEqual(asked.existed, [true], 'the workflow is written before the stepper is asked');
  assert.ok(asked.workflows[0].endsWith(join('stepper-site', 'stepper', 'sites', 'shop', 'workflows', 'shop_check_smoke.json')), asked.workflows[0]);
  assert.ok(asked.siteDir.endsWith('stepper-site'), asked.siteDir);
  const clean = async (o) => ({ reports: o.workflows.map((w) => ({ path: w, ok: true, errors: [], warnings: [] })) });
  assert.deepEqual(await validateChecks(ui.files, ui.spec, ui.args, clean), { ok: true, value: undefined });
  const down = await validateChecks(ui.files, ui.spec, ui.args, async () => { throw new Error('STEPPER_DIR /nowhere is not a folder'); });
  assert.deepEqual(down, { ok: false, exit: 3, stdout: [], stderr: ['GATE FAILED (stepper validate): STEPPER_DIR /nowhere is not a folder'] });
});

// - [ ] `plan(files, tarball, stubs, args, targets = TARGETS): Step<{ plan: RegenPlan; generated: Map<string, Content> }>`;
// - [ ] `apply(planned, stubs, args, targets = TARGETS): Step<{ lines: string[] }>` (the `wrote stub:` and `note:` lines);
test('plan adds the tarball to the generated files and refuses a hand edit with exit 4; apply writes and returns the "wrote stub:" and "note:" lines', () => {
  const { plan, apply } = P();
  const h = through(HOOKS);
  const tarball = Buffer.from('tarball bytes');
  const { PFU_TARBALL_NAME } = dist('web/vendor.js');
  putFiles(h.args.outDir, { 'src/server/gone.custom.ts': 'export {};\n' });
  const p = plan(h.files, tarball, h.stubs, h.args);
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.ok(Buffer.from(p.value.generated.get(`vendor/${PFU_TARBALL_NAME}`)).equals(tarball), 'the tarball is a generated file');
  assert.deepEqual(p.value.plan.write, [...p.value.generated.keys()].sort(), 'a first generation writes every file');
  const a = apply(p.value, h.stubs, h.args);
  assert.deepEqual(a, { ok: true, value: { lines: [
    ...[...h.stubs.keys()].sort().map((s) => `wrote stub: ${s}`),
    'note: src/server/gone.custom.ts is left as it is: no resource declares hooks or actions for it any more, so nothing imports it',
  ] } });
  for (const [path, text] of h.files) assert.equal(readFileSync(join(h.args.outDir, path), 'utf8'), text, `${path} written`);
  // A hand edit is refused, exit 4, today's line; --force overwrites it.
  writeFileSync(join(h.args.outDir, 'package.json'), 'edited by hand\n');
  const again = plan(h.files, tarball, h.stubs, h.args);
  assert.deepEqual(again, { ok: false, exit: 4, stderr: [], stdout: ['- package.json was edited since the last generation: pass --force to overwrite it, or list it in .codegen-keep to keep it as it is'] });
  const forced = plan(h.files, tarball, h.stubs, { ...h.args, force: true });
  assert.equal(forced.ok, true);
  assert.ok(forced.value.plan.write.includes('package.json'));
});

// - [ ] `gate(model: ApiModel, notes: readonly string[], args: BuildArgs, run: GateRunner): Step<{ okLine: string }>`.
// - [ ] `GateRunner = (step, command, args, options: { cwd, env }) => { status, signal, error?, stdout, stderr }`: the
//       shape of `spawnSync`'s result. The CLI passes one that calls `spawnSync`; a test passes a recorder and reads
//       the steps a gate would run (names, commands, arguments, order) without running them.
test('gate with a recording GateRunner: the TypeScript steps in order, today\'s ok line, and GATE FAILED (exit 3) at the first failing step', () => {
  const { gate } = P();
  const h = through(HOOKS);
  const n = h.model.resources.length;
  const out = h.args.outDir;
  const tsc = join(out, 'node_modules', '.bin', 'tsc');
  const ok = recorder();
  assert.deepEqual(gate(h.model, [], h.args, ok.runner), { ok: true, value: { okLine: `ok: ${n} resources, strict tsc clean, generated tests passed -> ${out}` } });
  assert.deepEqual(ok.calls.map((c) => [c.step, c.command, c.args]), [
    ['npm install', 'npm', ['install', '--no-audit', '--no-fund']],
    ['drizzle-kit', 'npm', ['run', 'db:generate']],
    ['tsc', tsc, ['-p', 'tsconfig.json']],
    ['generated tests', process.execPath, ['--test', 'test/**/*.test.ts']],
  ]);
  for (const c of ok.calls) assert.equal(c.cwd, out, `${c.step} runs in the app folder`);
  const ui = recorder();
  const uiArgs = { ...h.args, ui: 'shop' };
  assert.deepEqual(gate(h.model, [], uiArgs, ui.runner), { ok: true, value: { okLine: `ok: ${n} resources, UI "shop" built, strict tsc clean (server and web), generated tests passed -> ${out}` } });
  assert.deepEqual(ui.calls.map((c) => c.step), ['npm install', 'drizzle-kit', 'tsc', 'tsc (web)', 'vite build', 'generated tests']);
  assert.deepEqual(ui.calls[3].args, ['-p', 'tsconfig.web.json']);
  assert.deepEqual([ui.calls[4].command, ui.calls[4].args], ['npm', ['run', 'build']]);
  const failing = recorder((step) => (step === 'drizzle-kit' ? { status: 1, stdout: 'out\n', stderr: 'err\n' } : {}));
  const f = gate(h.model, [], h.args, failing.runner);
  assert.equal(f.ok, false);
  assert.equal(f.exit, 3);
  assert.deepEqual(f.stdout, []);
  assert.equal(f.stderr.join('\n').replace(/\n+$/, ''), 'GATE FAILED (drizzle-kit):\nout\nerr');
  assert.deepEqual(failing.calls.map((c) => c.step), ['npm install', 'drizzle-kit'], 'nothing runs after the failing step');
  const killed = gate(h.model, [], h.args, recorder((step) => (step === 'npm install' ? { status: null, signal: 'SIGKILL' } : {})).runner);
  assert.equal(killed.stderr.join('\n').replace(/\n+$/, ''), 'GATE FAILED (npm install):\nkilled by SIGKILL');
  const missing = gate(h.model, [], h.args, recorder((step) => (step === 'npm install' ? { status: null, error: new Error('spawnSync npm ENOENT') } : {})).runner);
  assert.equal(missing.stderr.join('\n').replace(/\n+$/, ''), 'GATE FAILED (npm install):\nspawnSync npm ENOENT');
});

test('gate with a recording GateRunner: the Python steps in order and today\'s ok lines, nothing run', () => {
  const { gate } = P();
  const saved = process.env.CODEGEN_PYTHON;
  process.env.CODEGEN_PYTHON = join(tempDir(), 'no-such-python');
  try {
    for (const ui of [undefined, 'shop']) {
      const h = through(HOOKS, ['--backend', 'python', ...(ui ? ['--ui', ui] : [])]);
      const n = h.model.resources.length;
      const rec = recorder(() => ({ stdout: '3.13\n' }));
      const r = gate(h.model, [], h.args, rec.runner);
      const okLine = ui
        ? `ok: ${n} resources, UI "${ui}" built, Python backend, ruff and strict mypy clean, web and generated tests passed -> ${h.args.outDir}`
        : `ok: ${n} resources, Python backend, ruff and strict mypy clean, generated tests passed -> ${h.args.outDir}`;
      assert.deepEqual(r, { ok: true, value: { okLine } }, JSON.stringify(rec.calls.map((c) => c.step)));
      const names = rec.calls.map((c) => c.step);
      const order = ui ? ['pip install', 'alembic', 'ruff', 'mypy', 'npm install', 'tsc (web)', 'vite build', 'web tests', 'pytest'] : ['pip install', 'alembic', 'ruff', 'mypy', 'pytest'];
      let at = -1;
      for (const s of order) {
        const i = names.indexOf(s, at + 1);
        assert.ok(i > at, `${s} should run after ${order[order.indexOf(s) - 1] ?? 'the start'}; steps: ${JSON.stringify(names)}`);
        at = i;
      }
      assert.equal(names.at(-1), 'pytest', 'pytest runs last');
      assert.equal(existsSync(join(h.args.outDir, '.venv')), false, 'nothing was run');
    }
  } finally {
    if (saved === undefined) delete process.env.CODEGEN_PYTHON; else process.env.CODEGEN_PYTHON = saved;
  }
});

// - [ ] `dist/backend/build.js` keeps its arguments, exit codes, output lines and their order; it only runs the steps
//       in order and prints and exits as their results say.
test('build.js prints and exits as the steps say: the same files, lines and exit code as running the steps in order', async () => {
  const { parseArgs, checkUiName, loadSpec, validate, render, vendorTarball, validateChecks, plan, apply, gate } = P();
  for (const extra of [[], ['--backend', 'python'], ['--ui', 'shop']]) {
    const cliOut = join(tempDir(), 'app');
    const env = stoppedGateEnv();
    const cli = await runCli([join(REPO, HOOKS), cliOut, ...extra], { env });
    // The same run, in-process, with a GateRunner that answers as the stopped gate does.
    const outDir = join(tempDir(), 'app');
    const stdout = [], stderr = [];
    let exit = 0;
    const steps = async () => {
      const a = parseArgs([join(REPO, HOOKS), outDir, ...extra]); if (!a.ok) return a;
      const u = checkUiName(a.value); if (!u.ok) return u;
      const l = loadSpec(join(REPO, HOOKS)); if (!l.ok) return l;
      const v = validate(l.value, a.value); if (!v.ok) return v;
      const r = render(v.value.spec, v.value.model, a.value); if (!r.ok) return r;
      const t = vendorTarball(v.value.spec, a.value); if (!t.ok) return t;
      const c = await validateChecks(r.value.files, v.value.spec, a.value); if (!c.ok) return c;
      const p = plan(r.value.files, t.value, r.value.stubs, a.value); if (!p.ok) return p;
      const w = apply(p.value, r.value.stubs, a.value); if (!w.ok) return w;
      stdout.push(...w.value.lines);
      const g = gate(v.value.model, p.value.plan.notes, a.value, (step, command) => (
        command === 'npm' ? { status: 1, signal: null, stdout: 'fake npm\n', stderr: '' }
          : { status: null, signal: null, error: Object.assign(new Error(`spawnSync ${command} ENOENT`), { code: 'ENOENT' }), stdout: '', stderr: '' }));
      if (!g.ok) return g;
      stdout.push(g.value.okLine);
      return { ok: true };
    };
    const saved = process.env.CODEGEN_PYTHON;
    process.env.CODEGEN_PYTHON = env.CODEGEN_PYTHON;
    let end;
    try {
      end = await steps();
    } finally {
      if (saved === undefined) delete process.env.CODEGEN_PYTHON; else process.env.CODEGEN_PYTHON = saved;
    }
    if (!end.ok) { stdout.push(...end.stdout); stderr.push(...end.stderr); exit = end.exit; }
    const what = `build ${extra.join(' ')}`;
    assert.equal(cli.status, exit, `${what}: exit code\n${tail(out(cli))}`);
    assert.equal(cli.stdout, printed(stdout), `${what}: stdout`);
    assert.equal(cli.stderr, printed(stderr), `${what}: stderr`);
    assertSameFiles(tree(cliOut), tree(outDir), `${what}: the files written`);
  }
});
