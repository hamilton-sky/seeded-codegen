// Edge cases (spec.md § Edge cases), one or more tests per row.
// The CLI rows run `node dist/backend/build.js` here and main at the branch point's build.js (helpers.mjs baseline),
// with the gate stopped at its first step, and hold the CLI to the pipeline steps that now own each answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  FEATURE_SPECS, HELPDESK, HELPDESK_PYTHON_LINE, LAYOUT_CLI, LONG, PYTHON_UNSUPPORTED, REPO, USAGE,
  assertSameFiles, baselineCli, baselineDist, dist, lastLine, out, plainSpec, putFiles, readSpec,
  repoCopy, res, run, runCli, specFile, standInTarget, stoppedGateEnv, tail, tempDir, tree,
} from './helpers.mjs';

const P = () => dist('backend/pipeline.js');
const T = () => dist('backend/targets.js');
const model = (spec) => dist('http/generate.js').buildApiModel(spec);
/** This checkout's CLI and main's, on the same arguments (`{out}` is replaced by a fresh folder for each). */
async function both(args, env = stoppedGateEnv()) {
  const now = join(tempDir(), 'app'), then = join(tempDir(), 'app');
  const a = await runCli(args.map((x) => (x === '{out}' ? now : x)), { env });
  const b = await runCli(args.map((x) => (x === '{out}' ? then : x)), { env, cli: baselineCli() });
  return { now: { ...a, dir: now }, then: { ...b, dir: then } };
}

// | `--backend python` with a spec using auth, owner, permissions, jobs or webhooks | exit 2, today's exact one `- `
// line naming them all and `--backend typescript`, nothing written |
test('--backend python with auth, owner, permissions, jobs or webhooks: exit 2, today\'s one line naming them and --backend typescript, nothing written', async () => {
  const { capabilityErrors } = dist('backend/target.js');
  const { TARGETS, PYTHON_TARGET } = T();
  const cases = [[HELPDESK, readSpec(HELPDESK)], ...PYTHON_UNSUPPORTED.map((f) => [specFile(FEATURE_SPECS[f].spec, f), FEATURE_SPECS[f].spec])];
  for (const [path, spec] of cases) {
    const { now, then } = await both([path, '{out}', '--backend', 'python']);
    assert.equal(now.status, 2, `${path}\n${tail(out(now))}`);
    assert.equal(now.stdout, then.stdout, `${path}: today's line`);
    assert.equal(now.stderr, '');
    assert.equal(existsSync(now.dir), false, `${path}: nothing written`);
    const lines = now.stdout.trimEnd().split('\n');
    assert.equal(lines.length, 1, 'one line');
    assert.ok(lines[0].includes('--backend typescript'));
    assert.deepEqual(lines, capabilityErrors(model(spec), PYTHON_TARGET, { ui: false }, TARGETS).map((m) => `- ${m}`), `${path}: capabilityErrors' message`);
  }
  // With --ui too, before the UI is rendered.
  const { now } = await both([HELPDESK, '{out}', '--backend', 'python', '--ui', 'desk']);
  assert.equal(now.status, 2);
  assert.equal(now.stdout, `${HELPDESK_PYTHON_LINE}\n`);
  assert.deepEqual(capabilityErrors(model(readSpec(HELPDESK)), PYTHON_TARGET, { ui: true }, TARGETS), [HELPDESK_PYTHON_LINE.slice(2)]);
});

// | `--backend <not registered>`, or a repeated or unknown argument | exit 1, today's usage line |
test('--backend <not registered>, or a repeated or unknown argument: exit 1 with today\'s usage line, from parseArgs', async () => {
  const spec = specFile(plainSpec());
  for (const extra of [['--backend', 'ruby'], ['--backend', 'cobol'], ['--backend'], ['--force', '--force'], ['--ui', 'a', '--ui', 'b'], ['--backend', 'python', '--backend', 'typescript'], ['--verbose'], ['stray']]) {
    const { now, then } = await both([spec, '{out}', ...extra]);
    assert.equal(now.status, 1, extra.join(' '));
    assert.equal(now.stderr, `${USAGE}\n`, extra.join(' '));
    assert.equal(now.stdout, then.stdout);
    assert.equal(now.stderr, then.stderr);
    assert.equal(existsSync(now.dir), false);
    assert.deepEqual(P().parseArgs([spec, now.dir, ...extra]), { ok: false, exit: 1, stdout: [], stderr: [USAGE] }, extra.join(' '));
  }
});

// | A spec with `checks` and no `--ui` | exit 2, today's `- checks: ...` line, after rendering as today |
test('a spec with checks and no --ui: exit 2 and today\'s "- checks: ..." line, after rendering (a render error comes first)', async () => {
  const checks = join(REPO, 'src', 'fixtures', 'checks.spec.json');
  const line = '- checks: the spec has checks, which are written into the app\'s stepper site as workflows; build with --ui <name>, or leave checks out.';
  for (const backend of ['typescript', 'python']) {
    const { now, then } = await both([checks, '{out}', '--backend', backend]);
    assert.equal(now.status, 2);
    assert.equal(now.stdout, `${line}\n`);
    assert.equal(now.stdout, then.stdout);
    assert.equal(existsSync(now.dir), false);
  }
  // A spec whose Python rendering fails: the render error, not the checks line, as today.
  const renders = { ...readSpec('src/fixtures/checks.spec.json') };
  renders.resources = renders.resources.map((r) => ({ ...r, name: 'ThingCustom' }));
  const path = specFile(renders, 'thing');
  const { now, then } = await both([path, '{out}', '--backend', 'python']);
  assert.equal(now.status, 2);
  assert.equal(now.stdout, then.stdout);
  assert.ok(!now.stdout.includes('- checks:'), now.stdout);
  // The same answers from the steps.
  const { parseArgs, validate, render, validateChecks } = P();
  const args = parseArgs([path, join(tempDir(), 'app'), '--backend', 'python']).value;
  const v = validate(renders, args);
  assert.equal(v.ok, true, 'the spec is valid; its rendering is what fails');
  assert.deepEqual(render(v.value.spec, v.value.model, args), { ok: false, exit: 2, stdout: now.stdout.trimEnd().split('\n'), stderr: [] });
  const ts = parseArgs([checks, join(tempDir(), 'app')]).value;
  const spec = readSpec('src/fixtures/checks.spec.json');
  const r = render(spec, model(spec), ts);
  assert.deepEqual(await validateChecks(r.value.files, spec, ts), { ok: false, exit: 2, stdout: [line], stderr: [] });
});

// | The stepper cannot run while checks are validated | exit 3, `GATE FAILED (stepper validate): ...` |
test('the stepper cannot run while checks are validated: exit 3, "GATE FAILED (stepper validate): ...", nothing written', async () => {
  const checks = join(REPO, 'src', 'fixtures', 'checks.spec.json');
  const nowhere = join(tempDir(), 'no-stepper-here');
  const env = stoppedGateEnv({ STEPPER_DIR: nowhere });
  const { now, then } = await both([checks, '{out}', '--ui', 'shop'], env);
  assert.equal(now.status, 3, tail(out(now)));
  assert.ok(now.stderr.startsWith('GATE FAILED (stepper validate): '), now.stderr);
  assert.equal(now.stderr, then.stderr);
  assert.equal(now.stdout, '');
  assert.equal(existsSync(now.dir), false);
  // The step says the same, with the default validateWorkflows and the same environment.
  const { parseArgs, render, validateChecks } = P();
  const spec = readSpec('src/fixtures/checks.spec.json');
  const args = parseArgs([checks, join(tempDir(), 'app'), '--ui', 'shop']).value;
  const r = render(spec, model(spec), args);
  const saved = process.env.STEPPER_DIR;
  process.env.STEPPER_DIR = nowhere;
  try {
    const c = await validateChecks(r.value.files, spec, args);
    assert.deepEqual(c, { ok: false, exit: 3, stdout: [], stderr: now.stderr.trimEnd().split('\n') });
  } finally {
    if (saved === undefined) delete process.env.STEPPER_DIR; else process.env.STEPPER_DIR = saved;
  }
});

// | A hand-edited generated file, or a write that stops halfway | exit 4, today's `- ` lines, nothing (more) written |
test('a hand-edited generated file: exit 4, today\'s "- " line, nothing written; plan says the same', async () => {
  const hooks = join(REPO, 'src', 'fixtures', 'hooks.spec.json');
  const env = stoppedGateEnv();
  for (const backend of ['typescript', 'python']) {
    const { now, then } = await both([hooks, '{out}', '--backend', backend], env);
    assert.equal(now.status, 3, 'the first generation is written, then the gate stops');
    for (const r of [now, then]) appendFileSync(join(r.dir, backend === 'python' ? 'server/app.py' : 'src/server/app.ts'), '// edited\n');
    const before = tree(now.dir);
    const a = await runCli([hooks, now.dir, '--backend', backend], { env });
    const b = await runCli([hooks, then.dir, '--backend', backend], { env, cli: baselineCli() });
    assert.equal(a.status, 4, tail(out(a)));
    assert.equal(a.stdout, b.stdout, 'today\'s lines');
    assert.match(a.stdout, /^- (src\/)?server\/app\.(ts|py) was edited since the last generation: pass --force/);
    assertSameFiles(tree(now.dir), before, 'nothing written');
    const { parseArgs, loadSpec, validate, render, plan } = P();
    const args = parseArgs([hooks, now.dir, '--backend', backend]).value;
    const v = validate(loadSpec(hooks).value, args);
    const r = render(v.value.spec, v.value.model, args);
    assert.deepEqual(plan(r.value.files, undefined, r.value.stubs, args), { ok: false, exit: 4, stdout: a.stdout.trimEnd().split('\n'), stderr: [] });
  }
});

test('a write that stops halfway: exit 4 from apply, today\'s "- " line, nothing more written', () => {
  const { parseArgs, loadSpec, validate, render, plan, apply } = P();
  const hooks = join(REPO, 'src', 'fixtures', 'hooks.spec.json');
  const outDir = join(tempDir(), 'app');
  const args = parseArgs([hooks, outDir]).value;
  const v = validate(loadSpec(hooks).value, args);
  const r = render(v.value.spec, v.value.model, args);
  const p = plan(r.value.files, undefined, r.value.stubs, args);
  assert.equal(p.ok, true);
  const changed = p.value.plan.write[0];
  putFiles(outDir, { [changed]: 'appeared after the plan\n' });
  const before = tree(outDir);
  const a = apply(p.value, r.value.stubs, args);
  assert.deepEqual(a, { ok: false, exit: 4, stdout: [`- applyRegen: ${changed} changed since the plan was made; generate again`], stderr: [] });
  assertSameFiles(tree(outDir), before, 'nothing more written');
});

// | Rendering twice gives different files | throws as today (`rendering is not deterministic`) |
test('rendering twice gives different files: render throws "rendering is not deterministic"', () => {
  const { parseArgs, render } = P();
  const args = parseArgs([specFile(plainSpec()), join(tempDir(), 'app')]).value;
  let n = 0;
  const flaky = standInTarget({ stubs: () => new Map(), render: () => new Map([['main.cob', `${n++}\n`]]) });
  const spec = plainSpec();
  assert.throws(() => render(spec, model(spec), { ...args, target: flaky }), (e) => e instanceof Error && e.message === 'rendering is not deterministic');
  // A target whose render is deterministic renders.
  const steady = standInTarget();
  assert.deepEqual(render(spec, model(spec), { ...args, target: steady }), { ok: true, value: { files: new Map([['main.cob', 'DISPLAY "HELLO".\n']]), stubs: new Map() } });
});

// | A stray file in an app (`.py` or not) | the layout check's message names `*_custom.py` or `*.custom.ts` as today |
test('a stray file in an app: the layout check names *_custom.py for .py and *.custom.ts otherwise, as today, from the registry', async () => {
  const { describe } = dist('backend/layout.js');
  const { TARGETS } = T();
  const hooks = join(REPO, 'src', 'fixtures', 'hooks.spec.json');
  const env = stoppedGateEnv();
  for (const backend of ['typescript', 'python']) {
    const { now, then } = await both([hooks, '{out}', '--backend', backend], env);
    for (const dir of [now.dir, then.dir]) putFiles(dir, { 'stray.py': 'x', 'notes.txt': 'x', 'src/extra.ts': 'x', 'server/extra.py': 'x' });
    const a = await run(process.execPath, [LAYOUT_CLI, now.dir]);
    const b = await run(process.execPath, [join(dirnameOf(baselineCli()), 'check-layout.js'), then.dir]);
    assert.equal(a.status, 5);
    assert.equal(a.stdout.split(now.dir).join('{out}'), b.stdout.split(then.dir).join('{out}'), `${backend}: today's lines`);
    for (const [path, pattern] of [['stray.py', '*_custom.py'], ['notes.txt', '*.custom.ts'], ['src/extra.ts', '*.custom.ts'], ['server/extra.py', '*_custom.py']]) {
      const line = describe({ kind: 'stray', path }, TARGETS);
      assert.equal(line, `- ${path} is not generated, not a ${pattern} file and not in .codegen-keep. Remove it, rename it to ${pattern}, or list it in .codegen-keep.`);
      assert.ok(a.stdout.split('\n').includes(line), `${backend}: ${line}`);
    }
  }
});
const dirnameOf = (p) => p.slice(0, p.lastIndexOf('/'));

// | `--ui` with a target that has no `webHost` (only a future backend; tested with a stand-in passed as
// `validate(spec, { ...args, target: standIn }, [TYPESCRIPT_TARGET, standIn])`) | exit 2, one `- ` line from
// `capabilityErrors` naming `ui`, the stand-in's `label` and `typescript` |
test('--ui with a stand-in target that has no webHost: validate exits 2 with one line naming ui, its label and typescript', () => {
  const { parseArgs, validate } = P();
  const { TYPESCRIPT_TARGET } = T();
  const standIn = standInTarget({ label: 'Fortran 77' });
  const spec = plainSpec();
  const args = parseArgs([specFile(spec), join(tempDir(), 'app'), '--ui', 'shop']).value;
  const r = validate(spec, { ...args, target: standIn }, [TYPESCRIPT_TARGET, standIn]);
  assert.equal(r.ok, false);
  assert.equal(r.exit, 2);
  assert.deepEqual(r.stderr, []);
  assert.equal(r.stdout.length, 1, JSON.stringify(r.stdout));
  const [line] = r.stdout;
  assert.ok(line.startsWith('- '), line);
  assert.match(line, /\bui\b/);
  assert.ok(line.includes('Fortran 77'), line);
  assert.ok(line.includes('typescript'), line);
});

// | A spec with field-option and hook errors in two resources | the same messages, in today's order |
test('field-option and hook errors in two resources: today\'s messages in today\'s order (resource by resource), through the validator list', () => {
  const { validateHouseSpec, HOUSE_VALIDATORS } = dist('http/spec.js');
  const r = (name, path) => res({
    name, path, operations: ['create', 'list', 'get', 'delete'],
    fields: [{ name: 'title', type: 'string' }, { name: 'due', type: 'string', format: 'date', default: 'soon' }],
    hooks: ['afterUpdate', 'onSave'],
  });
  const spec = { resources: [r('Alpha', 'alphas'), r('Beta', 'betas')] };
  const want = [
    'Alpha.due: default must be a date written YYYY-MM-DD; got "soon".',
    'Alpha: hook "afterUpdate" would never run: the resource has no "update" or "replace" operation and no counter.',
    'Alpha: hook "onSave" is not a hook. Hooks: beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete.',
    'Beta.due: default must be a date written YYYY-MM-DD; got "soon".',
    'Beta: hook "afterUpdate" would never run: the resource has no "update" or "replace" operation and no counter.',
    'Beta: hook "onSave" is not a hook. Hooks: beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete.',
  ];
  assert.deepEqual(baselineDist('http/spec.js').validateHouseSpec(spec), want, 'today\'s messages');
  assert.ok(Array.isArray(HOUSE_VALIDATORS), 'dist/http/spec.js should export HOUSE_VALIDATORS');
  assert.deepEqual(validateHouseSpec(spec), want);
  assert.deepEqual(HOUSE_VALIDATORS.flatMap((v) => v(spec)), want);
});

// | An unknown `ui.theme` | today's message, theme ids in today's order |
test('an unknown ui.theme: today\'s message with the theme ids in today\'s order, from THEME_IDS on the spec side', () => {
  const { validateHouseSpec } = dist('http/spec.js');
  const { THEME_IDS } = dist('http/ui-options.js');
  const spec = { ...plainSpec(), ui: { theme: 'neon' } };
  const want = ['ui.theme must be one of default, dark-compact, ocean, paper, terminal.'];
  assert.deepEqual(baselineDist('http/spec.js').validateHouseSpec(spec), want, 'today\'s message');
  assert.deepEqual(validateHouseSpec(spec), want);
  assert.deepEqual([...THEME_IDS], ['default', 'dark-compact', 'ocean', 'paper', 'terminal']);
});

// | `main` moves while the branch is built | the comparison still uses the branch point (`git merge-base HEAD main`) |
test('main moves while the branch is built: the comparison still uses the branch point', LONG, async () => {
  const root = repoCopy();
  const git = (...a) => {
    const r = spawnSync('git', ['-C', root, ...a], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.com', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@example.com' } });
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const point = git('merge-base', 'HEAD', 'main');
  // A new commit on main, not merged into the branch, that changes what main generates (a Python runtime file).
  const index = join(tempDir(), 'index');
  const withIndex = (...a) => {
    const r = spawnSync('git', ['-C', root, ...a], { encoding: 'utf8', env: { ...process.env, GIT_INDEX_FILE: index } });
    assert.equal(r.status, 0, `git ${a.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  withIndex('read-tree', 'main');
  const file = 'python-runtime/server/db.py';
  const text = `${git('show', `main:${file}`)}\n# main moved on\n`;
  const blobFile = join(tempDir(), 'blob');
  writeFileSync(blobFile, text);
  const blob = git('hash-object', '-w', blobFile);
  withIndex('update-index', '--cacheinfo', `100644,${blob},${file}`);
  const treeId = withIndex('write-tree');
  const moved = git('commit-tree', treeId, '-p', 'main', '-m', 'main moves on');
  git('update-ref', 'refs/heads/main', moved);
  assert.equal(git('merge-base', 'HEAD', 'main'), point, 'the branch point is where it was');
  const r = await run(process.execPath, [join(root, 'trial', 'compare-generated.mjs')], { cwd: root, timeoutMs: 2 * 60 * 60 * 1000 });
  assert.match(lastLine(r.stdout), /^compare: (\d+) of \1 cases identical \(\d+ trees\)$/, `the last line; got:\n${tail(out(r))}`);
  assert.equal(r.status, 0);
});
