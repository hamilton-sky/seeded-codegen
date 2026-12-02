// Goal and the bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCEPT_BACKEND, ACCEPT_UI, ALL_TARGETS, DRIVER, MIN, REPORT, exclusive, lines, node, tail, wiredTargets,
} from './helpers.mjs';

const assertAllWired = () => {
  const missing = ALL_TARGETS.filter((t) => !wiredTargets().includes(t));
  assert.deepEqual(missing, [], `all eight targets should be wired; missing ${missing.join(', ')}`);
};

// - `node trial/phase4/driver.mjs --validate` prints `validate: 9 workflows valid, 0 invalid` on the new stepper main.
//   Every judge workflow validates.
test('driver.mjs --validate prints "validate: 9 workflows valid, 0 invalid"', { timeout: 20 * MIN }, async () => {
  const r = await node(DRIVER, ['--validate'], { timeoutMs: 15 * MIN });
  assert.equal(r.status, 0, tail(r));
  assert.equal(lines(r.stdout.trim()).at(-1), 'validate: 9 workflows valid, 0 invalid');
});

// - `PHASE4_RUNS=/home/claude/trial-phase4-run2 PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/driver.mjs --status`
//   prints `phase4: 32 of 32 cells have a result`.
test('driver.mjs --status prints "phase4: 32 of 32 cells have a result" for run 2', { timeout: 5 * MIN }, async () => {
  const r = await node(DRIVER, ['--status'], {
    env: { PHASE4_RUNS: '/home/claude/trial-phase4-run2', PHASE4_RESULTS: 'trial/results-phase4-run2' }, timeoutMs: 3 * MIN,
  });
  assert.equal(lines(r.stdout.trim()).at(-1), 'phase4: 32 of 32 cells have a result', tail(r));
  assert.equal(r.status, 0);
});

// - `PHASE4_RESULTS=trial/results-phase4-run2 node trial/phase4/report.mjs --check --report trial/REPORT-phase4-run2.md --compare trial/results-phase4/all-runs.json`
//   prints `report: 32 cells, every metric filled`.
test('report.mjs --check --compare prints "report: 32 cells, every metric filled"', { timeout: 5 * MIN }, async () => {
  const r = await node(REPORT, ['--check', '--report', 'trial/REPORT-phase4-run2.md', '--compare', 'trial/results-phase4/all-runs.json'],
    { env: { PHASE4_RESULTS: 'trial/results-phase4-run2' }, timeoutMs: 3 * MIN });
  assert.equal(r.status, 0, tail(r));
  assert.equal(lines(r.stdout.trim()).at(-1), 'report: 32 cells, every metric filled');
});

// - On the new stepper main, all of these pass:
//   - `npm run accept:ui` prints `accept:ui: 9 workflows passed, 0 failed, <S> screenshots`;
//   - `npm run accept:backend` prints `<P> passed, 0 failed`;
//   - `npm run build && node --test "dist/**/*.test.js"` prints `# fail 0`.
// (The acceptance command has just run npm run build, so the tests run what each npm script runs after it.)
test('accept:ui prints "accept:ui: 9 workflows passed, 0 failed, <S> screenshots"', { timeout: 240 * MIN }, async () => {
  assertAllWired();
  const r = await exclusive(() => node(ACCEPT_UI, [], { timeoutMs: 180 * MIN }));
  assert.equal(r.status, 0, tail(r));
  assert.match(lines(r.stdout.trim()).at(-1), /^accept:ui: 9 workflows passed, 0 failed, \d+ screenshots$/);
});

test('accept:backend prints "<P> passed, 0 failed" over all eight targets', { timeout: 240 * MIN }, async () => {
  assertAllWired();
  const r = await exclusive(() => node(ACCEPT_BACKEND, [], { timeoutMs: 180 * MIN }));
  assert.equal(r.status, 0, tail(r));
  for (const t of ALL_TARGETS) assert.ok(lines(r.stdout).some((l) => new RegExp(`^${t}: \\d+ passed, 0 failed$`).test(l)), `${t} should pass:\n${r.stdout}`);
  assert.match(lines(r.stdout.trim()).at(-1), /^\d+ passed, 0 failed$/);
});

// The unit suite's "# fail 0" is the commands.md Test command itself, which passes at the starting commit already and
// is run by the conductor after every ticket; a test here could not tell built from not built.
