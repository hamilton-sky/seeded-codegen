// Goal and the bar (spec.md § Goal and the bar).
// The unit suite runs in copies of this checkout (helpers.mjs repoCopy), never in it, so dist/ here is left alone;
// main at the branch point's suite runs in its own build (helpers.mjs baseline). Needs no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { LONG, REPO, baseline, branchPoint, buildIn, nonEmptyLines, repoCopy, run, tail } from './helpers.mjs';

const UNIT = { timeoutMs: 60 * 60 * 1000 };

/** `node --test "dist/**\/*.test.js"` in root (already built): its summary counts and the names of the tests that passed. */
async function unitSuite(root) {
  const r = await run(process.execPath, ['--test', '--test-reporter=tap', 'dist/**/*.test.js'], { cwd: root, ...UNIT });
  const count = (k) => Number((r.stdout.match(new RegExp(`^# ${k} (\\d+)$`, 'm')) ?? [])[1]);
  const passed = new Set(nonEmptyLines(r.stdout).map((l) => l.match(/^ok \d+ - (.*?)(?: # .*)?$/)?.[1]).filter(Boolean));
  return { r, tests: count('tests'), pass: count('pass'), fail: count('fail'), skipped: count('skipped'), todo: count('todo'), passed };
}

// - Every existing test passes unchanged; none is weakened, skipped or deleted. That is the unit suite (golden and
//   parity tests included), ...
// - The new pipeline steps have unit tests that run without spawning node. (and "the layering, registry, pipeline and
//   schema tests pass", map.md's bar)
test('the bar: the unit suite passes with every test of the branch point unchanged and passing, none skipped, and the new unit tests added', LONG, async () => {
  const point = branchPoint();
  const changed = spawnSync('git', ['-C', REPO, 'diff', '--name-only', '--diff-filter=DMRT', point, '--', 'src/**/*.test.ts', 'src/*.test.ts', 'src/render-golden.test.json', 'src/fixtures'], { encoding: 'utf8' });
  assert.equal(changed.status, 0, changed.stderr);
  assert.deepEqual(nonEmptyLines(changed.stdout), [], 'no existing test, golden file or fixture is changed or deleted');
  const before = await unitSuite(baseline());
  assert.equal(before.fail, 0, `main's suite should pass at the branch point\n${tail(before.r.stdout)}`);
  assert.ok(before.passed.size > 0 && before.tests > 0, `the branch point's test names and counts should be read from its TAP output\n${tail(before.r.stdout)}`);
  const now = await unitSuite(repoCopy());
  assert.equal(now.fail, 0, `the unit suite should print "# fail 0"\n${tail(now.r.stdout)}`);
  assert.equal(now.r.status, 0);
  assert.ok(now.skipped + now.todo <= before.skipped + before.todo, 'no test is newly skipped');
  const missing = [...before.passed].filter((name) => !now.passed.has(name));
  assert.deepEqual(missing, [], 'every test that passed at the branch point still passes, under the same name');
  assert.ok(now.tests > before.tests, `the bar's new unit tests (layering, registry, pipeline, schema) join the suite: ${now.tests} tests now, ${before.tests} at the branch point`);
});

// - `src/web/` (test files aside) imports nothing from `src/backend/`, and `src/http/spec.ts` imports nothing from
//   `src/web/`, each proven by a unit test. ...
test('the bar: a unit test fails when a file under src/web/ imports from src/backend/', LONG, async () => {
  const root = repoCopy({ build: false });
  writeFileSync(join(root, 'src', 'web', 'acceptance-probe.ts'), 'import { kebab } from "../backend/names";\nexport const probe = kebab("AcceptanceProbe");\n');
  buildIn(root);
  const s = await unitSuite(root);
  assert.ok(s.fail >= 1, `the unit suite should fail on src/web/acceptance-probe.ts importing ../backend/names; it printed "# fail ${s.fail}"`);
});

test('the bar: a unit test fails when src/http/spec.ts imports from src/web/', LONG, async () => {
  const root = repoCopy({ build: false });
  appendFileSync(join(root, 'src', 'http', 'spec.ts'), '\nimport { THEMES as acceptanceProbe } from "../web/themes";\nexport const ACCEPTANCE_PROBE = acceptanceProbe.length;\n');
  buildIn(root);
  const s = await unitSuite(root);
  assert.ok(s.fail >= 1, `the unit suite should fail on src/http/spec.ts importing ../web/themes; it printed "# fail ${s.fail}"`);
});
