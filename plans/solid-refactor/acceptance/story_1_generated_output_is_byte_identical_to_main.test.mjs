// Story 1: Generated output is byte-identical to main
// Runs `node trial/compare-generated.mjs` from outside: here in this checkout, and in copies of it (helpers.mjs
// repoCopy) where one thing the comparison must look at is changed on purpose, to show that it does look.
// Needs git and the local `main` branch; no network, no Python.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  COMPARE, ENV, LONG, REPO, buildIn, lastLine, nonEmptyLines, out, repoCopy, run, shippedSpecs, sourceFiles, tail, tempDir,
} from './helpers.mjs';

const IDENTICAL = /^compare: (\d+) of (\d+) cases identical \((\d+) trees\)$/;
const DIFFER = /^compare: (\d+) of (\d+) cases differ$/;
const RUN = { timeoutMs: 2 * 60 * 60 * 1000 };

const compare = (args = [], opts = {}) => run(process.execPath, [opts.script ?? COMPARE, ...args], { ...RUN, ...opts });
const status = (cwd) => spawnSync('git', ['-C', cwd, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' }).stdout;

/** In a copy of the checkout: replaces `from` with `to` in every non-test source file under src/ holding it, then builds. */
function mutateSource(root, from, to) {
  let changed = 0;
  for (const f of sourceFiles(join(root, 'src'))) {
    const text = readFileSync(f, 'utf8');
    if (!text.includes(from)) continue;
    writeFileSync(f, text.split(from).join(to));
    changed++;
  }
  assert.ok(changed > 0, `no source file under src/ holds ${JSON.stringify(from)}`);
  buildIn(root);
}

// - [ ] `node trial/compare-generated.mjs` builds `main` at the branch point (`git merge-base HEAD main`) from `git
//       archive` into a temporary folder, compiles it with the repo's `tsc`, and runs both CLIs over the same cases.
// - [ ] Both sides run with the gate stopped at its first step (an `npm` on `PATH` that exits 1; `CODEGEN_PYTHON`
//       naming an interpreter that does not exist), so a case needs no network and no Python.
// - [ ] The last line is `compare: <N> of <N> cases identical (<T> trees)` and the exit code 0 when nothing differs;
//       otherwise one line per differing case naming what differs, `compare: <D> of <N> cases differ`, exit 1.
test('compare-generated.mjs builds main at the branch point in a temporary folder, stops both gates itself, and ends "compare: <N> of <N> cases identical (<T> trees)", exit 0', LONG, async () => {
  assert.ok(existsSync(COMPARE), 'trial/compare-generated.mjs should exist');
  // An npm and a python3.13 (the gate's default interpreter) on PATH that only record that they ran: the script must
  // stop the gate with its own.
  const bin = tempDir('sr-trap-');
  const marker = join(bin, 'ran');
  for (const name of ['npm', 'python3.13']) {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${marker}"\nexit 1\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const { CODEGEN_PYTHON: _p, ...env } = ENV;
  const before = status(REPO);
  const r = await compare([], { env: { ...env, PATH: `${bin}:${ENV.PATH}` } });
  assert.match(lastLine(r.stdout), IDENTICAL, `the last line; got:\n${tail(out(r))}`);
  const [, n, all] = lastLine(r.stdout).match(IDENTICAL);
  assert.equal(n, all, 'every case should be identical');
  assert.equal(r.status, 0, tail(out(r)));
  assert.equal(existsSync(marker), false, `the cases should not run the npm or python on PATH (the gate is stopped by the script); they ran:\n${existsSync(marker) ? readFileSync(marker, 'utf8') : ''}`);
  assert.equal(status(REPO), before, 'the comparison should work in temporary folders, leaving the checkout as it was');
});

// - [ ] The cases are every `targets/*/spec.json`, `examples/**/*.spec.json` and `src/fixtures/*.spec.json`, each with
//       `--backend typescript` and `--backend python`, each with and without `--ui <name>` (the target folder's name,
//       else `app`), each run twice into the same folder (a first generation, then a regeneration).
// - [ ] `--base <ref>` compares against another commit; against the commit before PR #19 (`8b64587`) it exits 1 (the
//       Python cases differ), which shows the comparison is not vacuous.
test('--base 8b64587 exits 1, every Python case (each shipped spec, with and without --ui) differs, and the last line is "compare: <D> of <N> cases differ"', LONG, async () => {
  const specs = shippedSpecs();
  const r = await compare(['--base', '8b64587']);
  assert.match(lastLine(r.stdout), DIFFER, `the last line; got:\n${tail(out(r))}`);
  const [, d, n] = lastLine(r.stdout).match(DIFFER).map(Number);
  assert.equal(r.status, 1, tail(out(r)));
  assert.ok(n >= specs.length * 4, `N should count every shipped spec (${specs.length}) with both backends, with and without --ui (at least ${specs.length * 4}); got ${n}`);
  assert.ok(d >= specs.length * 2, `every Python case should differ (8b64587 has no --backend python): at least ${specs.length * 2}; got ${d}`);
  const caseLines = nonEmptyLines(r.stdout).slice(0, -1);
  assert.ok(caseLines.length >= d, `one line per differing case (${d}); got ${caseLines.length} lines before the last`);
  assert.ok(caseLines.filter((l) => /python/i.test(l)).length >= specs.length * 2, `the lines should name the differing Python cases; got:\n${tail(caseLines.join('\n'))}`);
});

// - [ ] For each case it compares the exit code, stdout and stderr (the output folder's path replaced by a fixed
//       token), every file written (path and bytes, `.codegen-manifest.json`, stubs and the vendored tarball included),
//       and the layout check's output and exit code on that folder with tool output and stray files added.
// - [ ] It also compares the v2 renderer's files (`renderApi(buildApiModel(spec))` from `dist/http/generate.js`) for
//       every spec `validateApiSpec` accepts.
describe('the comparison sees each thing it compares (a copy of the checkout with one change it must catch)', { concurrency: true }, () => {
  const differs = async (what, change) => {
    const root = repoCopy({ build: false });
    change(root);
    const r = await compare([], { cwd: root, script: join(root, 'trial', 'compare-generated.mjs') });
    assert.match(lastLine(r.stdout), DIFFER, `${what}: the last line; got:\n${tail(out(r))}`);
    const [, d] = lastLine(r.stdout).match(DIFFER).map(Number);
    assert.ok(d >= 1, `${what}: at least one case should differ; got ${d}`);
    assert.equal(r.status, 1, `${what}: exit 1\n${tail(out(r))}`);
    assert.ok(nonEmptyLines(r.stdout).length >= d + 1, `${what}: one line per differing case`);
  };

  test('stdout: a changed "wrote stub:" line', LONG, () => differs('stdout', (root) => mutateSource(root, 'wrote stub: ', 'wrote stub:  ')));
  test('stderr: a changed "GATE FAILED" line', LONG, () => differs('stderr', (root) => mutateSource(root, 'GATE FAILED (', 'GATE FAILED  (')));
  test('the layout check\'s output: a changed stray-file message', LONG, () => differs('layout', (root) => mutateSource(root, 'is not generated, not a ', 'is not generated, not  a ')));
  test('the bytes of a written file: a changed Python runtime file', LONG, () => differs('files', (root) => {
    appendFileSync(join(root, 'python-runtime', 'server', 'db.py'), '# changed\n');
    buildIn(root);
  }));
  test('the v2 renderer\'s files: a changed renderApi package.json', LONG, () => differs('v2', (root) => mutateSource(root, '"generated-api"', '"generated-api-changed"')));
});
