// Story 3: A new backend is one folder plus one registry line
// Calls the registry (dist/backend/targets.js), parseArgs (dist/backend/pipeline.js), the layout check
// (dist/backend/layout.js) and regeneration (dist/backend/regen.js) with a stand-in third target, and the CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  USAGE, dist, out, putFiles, runCli, sha256, specFile, plainSpec, standInTarget, tail, tempDir,
} from './helpers.mjs';

// - [ ] `TARGETS` (`dist/backend/targets.js`) lists the TypeScript target and the Python target, in that order;
//       `targetById("typescript")` and `targetById("python")` return them; TypeScript stays the default.
test('TARGETS lists TypeScript then Python; targetById finds them; TypeScript is the default', async () => {
  const { TARGETS, targetById, DEFAULT_TARGET, TYPESCRIPT_TARGET, PYTHON_TARGET } = dist('backend/targets.js');
  assert.deepEqual(TARGETS.map((t) => t.id), ['typescript', 'python']);
  assert.equal(TARGETS[0], TYPESCRIPT_TARGET);
  assert.equal(TARGETS[1], PYTHON_TARGET);
  assert.equal(targetById('typescript'), TYPESCRIPT_TARGET);
  assert.equal(targetById('python'), PYTHON_TARGET);
  assert.equal(targetById('ruby'), undefined);
  assert.equal(DEFAULT_TARGET, TYPESCRIPT_TARGET);
  assert.deepEqual([TYPESCRIPT_TARGET.label, PYTHON_TARGET.label], ['TypeScript', 'Python']);
  const { parseArgs } = dist('backend/pipeline.js');
  const r = parseArgs([specFile(plainSpec()), join(tempDir(), 'app')]);
  assert.equal(r.ok, true);
  assert.equal(r.value.target, TYPESCRIPT_TARGET, 'no --backend: the TypeScript target');
});

// - [ ] The CLI's `--backend` choices and the usage line come from the registry: the usage line is still
//       `usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]`.
test('the --backend choices and the usage line come from the registry; the usage line is unchanged', async () => {
  const { parseArgs } = dist('backend/pipeline.js');
  const { TARGETS, PYTHON_TARGET } = dist('backend/targets.js');
  const bad = parseArgs(['only-one-argument'], TARGETS);
  assert.deepEqual(bad, { ok: false, exit: 1, stdout: [], stderr: [USAGE] });
  const py = parseArgs([specFile(plainSpec()), join(tempDir(), 'app'), '--backend', 'python'], TARGETS);
  assert.equal(py.ok && py.value.target, PYTHON_TARGET);
  // Only the registry's ids: an empty registry has none.
  const none = parseArgs([specFile(plainSpec()), join(tempDir(), 'app'), '--backend', 'python'], TARGETS.filter((t) => t.id !== 'python'));
  assert.equal(none.ok, false, '--backend python is refused by a registry without Python');
  assert.equal(none.exit, 1);
  const r = await runCli([]);
  assert.equal(r.status, 1);
  assert.equal(r.stderr, `${USAGE}\n`, tail(out(r)));
});

// - [ ] `parseArgs(argv, targets)` given a registry with a stand-in third target accepts `--backend <its id>`, and the
//       usage line it reports lists it.
test('parseArgs with a stand-in third target accepts --backend <its id>, and its usage line lists it', () => {
  const { parseArgs } = dist('backend/pipeline.js');
  const { TARGETS } = dist('backend/targets.js');
  const standIn = standInTarget();
  const targets = [...TARGETS, standIn];
  const r = parseArgs([specFile(plainSpec()), join(tempDir(), 'app'), '--backend', 'cobol'], targets);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.value.target, standIn);
  const bad = parseArgs([specFile(plainSpec()), join(tempDir(), 'app'), '--backend', 'fortran'], targets);
  assert.deepEqual(bad, { ok: false, exit: 1, stdout: [], stderr: ['usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python|cobol] [--force]'] });
});

// - [ ] A target's layout and regen rules are these `BackendTarget` fields: `isCustomFile`, `customPattern`,
//       `sourceExtensions`, `customDirs`, `ignored: { dirs, paths, files, anyDepthDirs, suffixes }`.
test('each target declares its layout and regen rules: isCustomFile, customPattern, sourceExtensions, customDirs and ignored', () => {
  const { TYPESCRIPT_TARGET: ts, PYTHON_TARGET: py, TARGETS } = dist('backend/targets.js');
  assert.equal(ts.customPattern, '*.custom.ts');
  assert.equal(py.customPattern, '*_custom.py');
  assert.deepEqual([...ts.sourceExtensions], ['.ts']);
  assert.deepEqual([...py.sourceExtensions], ['.py']);
  assert.deepEqual([...ts.customDirs], ['src/server']);
  assert.deepEqual([...py.customDirs], ['server']);
  for (const p of ['src/server/todo.custom.ts', 'a/b/c/x.custom.ts', 'x.custom.ts']) {
    assert.equal(ts.isCustomFile(p), true, `${p} is TypeScript custom code`);
    assert.equal(py.isCustomFile(p), false, `${p} is not Python custom code`);
  }
  for (const p of ['server/todo_custom.py', 'a/b/c/x_custom.py']) {
    assert.equal(py.isCustomFile(p), true, `${p} is Python custom code`);
    assert.equal(ts.isCustomFile(p), false, `${p} is not TypeScript custom code`);
  }
  for (const p of ['src/server/app.ts', 'server/app.py', 'custom.ts']) for (const t of TARGETS) assert.equal(t.isCustomFile(p), false, `${p} is not custom (${t.id})`);
  // Together they keep today's tool output.
  const union = (k) => new Set(TARGETS.flatMap((t) => [...t.ignored[k]]));
  for (const d of ['node_modules', 'dist', 'drizzle', '.git', '.venv', '.mypy_cache', '.ruff_cache', '.pytest_cache']) assert.ok(union('dirs').has(d), `ignored.dirs should hold ${d}`);
  assert.ok(union('paths').has('migrations/versions'));
  assert.ok(union('files').has('package-lock.json'));
  assert.ok(union('anyDepthDirs').has('__pycache__'));
  for (const s of ['.tsbuildinfo', '.pyc']) assert.ok(union('suffixes').has(s), `ignored.suffixes should hold ${s}`);
});

/** An app folder with an empty manifest and the stand-in's custom files, tool output and strays. */
function standInApp() {
  const { manifestText } = dist('backend/regen.js');
  const dir = tempDir('sr-layout-');
  putFiles(dir, {
    '.codegen-manifest.json': manifestText({ 'main.cob': sha256('DISPLAY.\n') }),
    'main.cob': 'DISPLAY.\n',
    '_build/out.o': 'x',
    'cobol/gen/x.cob': 'x',
    'cobol.lock': 'x',
    'cobol/__cobcache__/y.bin': 'x',
    'cobol/z.cobo': 'x',
    'cobol/orders_custom.cob': 'person',
    'deep/er/still_custom.cob': 'person',
    'cobol/stray.cob': 'x',
    'notes.txt': 'x',
    'stray.py': 'x',
  });
  return dir;
}

// - [ ] The layout check uses the union of the targets' rules: `listAppFiles(appDir, targets = TARGETS)`,
//       `checkLayout(appDir, targets = TARGETS)`, `describe(problem, targets = TARGETS)`. Given a stand-in target, its
//       custom files are not problems and its `ignored.dirs` are not listed.
test('the layout check takes the targets: a stand-in\'s custom files are not problems, its tool output is not listed, its strays name its pattern', () => {
  const { listAppFiles, checkLayout, describe } = dist('backend/layout.js');
  const { TARGETS } = dist('backend/targets.js');
  const standIn = standInTarget();
  const targets = [...TARGETS, standIn];
  const dir = standInApp();
  const listed = listAppFiles(dir, targets);
  for (const p of ['_build/out.o', 'cobol/gen/x.cob', 'cobol.lock', 'cobol/__cobcache__/y.bin', 'cobol/z.cobo']) assert.ok(!listed.includes(p), `${p} is the stand-in's tool output, not listed`);
  for (const p of ['main.cob', 'cobol/orders_custom.cob', 'cobol/stray.cob', 'notes.txt', 'stray.py']) assert.ok(listed.includes(p), `${p} should be listed`);
  assert.ok(listAppFiles(dir).includes('_build/out.o'), 'with the default registry, _build/ is not tool output');
  const problems = checkLayout(dir, targets);
  const byPath = (a, b) => (a.path < b.path ? -1 : 1);
  assert.deepEqual([...problems].sort(byPath), [
    { kind: 'stray', path: 'cobol/stray.cob' },
    { kind: 'stray', path: 'notes.txt' },
    { kind: 'stray', path: 'stray.py' },
  ]);
  const text = (path) => describe({ kind: 'stray', path }, targets);
  assert.equal(text('cobol/stray.cob'), '- cobol/stray.cob is not generated, not a *_custom.cob file and not in .codegen-keep. Remove it, rename it to *_custom.cob, or list it in .codegen-keep.');
  assert.equal(text('notes.txt'), '- notes.txt is not generated, not a *.custom.ts file and not in .codegen-keep. Remove it, rename it to *.custom.ts, or list it in .codegen-keep.');
  assert.equal(text('stray.py'), '- stray.py is not generated, not a *_custom.py file and not in .codegen-keep. Remove it, rename it to *_custom.py, or list it in .codegen-keep.');
  // With the default registry the stand-in's files are strays like any other.
  const defaults = checkLayout(dir).map((p) => p.path);
  for (const p of ['cobol/orders_custom.cob', '_build/out.o']) assert.ok(defaults.includes(p), `${p} is a stray without the stand-in`);
});

// - [ ] Regeneration uses them too: `planRegen(outDir, files, stubs, force, targets = TARGETS): RegenPlan` and
//       `applyRegen(outDir, plan, files, stubs, targets = TARGETS): void`. Given a stand-in target, a file it calls custom is
//       never written over, deleted or put in the manifest, and one in its `customDirs` that `stubs` does not name is in
//       `plan.notes`, as `*.custom.ts` and `*_custom.py` are today.
test('regeneration takes the targets: a stand-in\'s custom files are never written over, deleted or listed, and unasked ones in its customDirs are notes', () => {
  const { planRegen, applyRegen, manifestText, readManifest } = dist('backend/regen.js');
  const { TARGETS } = dist('backend/targets.js');
  const standIn = standInTarget();
  const targets = [...TARGETS, standIn];
  const dir = tempDir('sr-regen-');
  putFiles(dir, {
    '.codegen-manifest.json': manifestText({ 'main.cob': sha256('old\n'), 'cobol/old_custom.cob': sha256('person old\n') }),
    'main.cob': 'old\n',
    'cobol/old_custom.cob': 'person old\n',
    'cobol/orphan_custom.cob': 'person orphan\n',
    'cobol/orders_custom.cob': 'person orders\n',
  });
  const files = new Map([['main.cob', 'new\n'], ['cobol/orders_custom.cob', 'generated over it\n'], ['lib/deep_custom.cob', 'generated\n']]);
  const stubs = new Map([['cobol/orders_custom.cob', 'stub orders\n'], ['cobol/new_custom.cob', 'stub new\n']]);
  const plan = planRegen(dir, files, stubs, false, targets);
  assert.deepEqual(plan.refused, [], JSON.stringify(plan.refusals));
  assert.deepEqual(plan.write, ['main.cob'], 'only the generated, non-custom file is written');
  assert.deepEqual(plan.delete, [], 'a custom file is never deleted');
  assert.deepEqual(plan.stubs, ['cobol/new_custom.cob']);
  assert.deepEqual([...plan.notes].sort(), ['cobol/old_custom.cob', 'cobol/orphan_custom.cob']);
  applyRegen(dir, plan, files, stubs, targets);
  assert.equal(readFileSync(join(dir, 'main.cob'), 'utf8'), 'new\n');
  assert.equal(readFileSync(join(dir, 'cobol/orders_custom.cob'), 'utf8'), 'person orders\n', 'never written over');
  assert.equal(readFileSync(join(dir, 'cobol/old_custom.cob'), 'utf8'), 'person old\n', 'never deleted');
  assert.equal(existsSync(join(dir, 'lib/deep_custom.cob')), false, 'a custom path at any depth is never written');
  assert.equal(readFileSync(join(dir, 'cobol/new_custom.cob'), 'utf8'), 'stub new\n');
  const manifest = readManifest(dir);
  assert.deepEqual(Object.keys(manifest.files), ['main.cob'], 'custom files are never put in the manifest');
  // With the default registry the stand-in's files are ordinary generated paths.
  const plain = planRegen(dir, files, stubs, false);
  assert.ok(plain.refused.includes('cobol/orders_custom.cob') || plain.write.includes('cobol/orders_custom.cob'), 'without the stand-in, cobol/orders_custom.cob is not custom');
});
