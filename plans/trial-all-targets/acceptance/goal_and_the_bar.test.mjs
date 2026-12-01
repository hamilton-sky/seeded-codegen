// Goal and the bar (spec.md § Goal and the bar), checked on the repo itself once ticket 06 has run the trial:
// the driver's --status and the report's --check, both read-only, with the default PHASE4_RESULTS
// (trial/results-phase4) and the default report (trial/REPORT-phase4.md).
// Bar items 3 (`npm run accept:ui` and `npm run accept:backend` still pass) and 4 (the commands.md Test command
// passes) already hold before this feature is built, so a test of them could not tell built from not built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DRIVER, ENV, LONG, REPO, REPORT, existsSync, join, lastLine, run, tail } from './helpers.mjs';

/** Our environment without any PHASE4_* variable, so the commands read their defaults. */
const defaults = () => Object.fromEntries(Object.entries(ENV).filter(([k]) => !k.startsWith('PHASE4_')));

// 1. `node trial/phase4/driver.mjs` completes all 20 cells: `node trial/phase4/driver.mjs --status` prints
//    `phase4: 20 of 20 cells have a result` and exits 0 (a cell may fail its checks, but its result file says why;
//    a `budget_stop` result for a cell not started under the $25 limit counts).
test('bar: node trial/phase4/driver.mjs --status prints "phase4: 20 of 20 cells have a result" and exits 0', LONG, async () => {
  const r = await run(process.execPath, [DRIVER, '--status'], { env: defaults() });
  assert.equal(lastLine(r.stdout), 'phase4: 20 of 20 cells have a result', tail(r));
  assert.equal(r.status, 0);
});

// 2. `trial/REPORT-phase4.md` exists and `node trial/phase4/report.mjs --check` prints
//    `report: 20 cells, every metric filled` and exits 0.
test('bar: trial/REPORT-phase4.md exists and report.mjs --check prints "report: 20 cells, every metric filled"', LONG, async () => {
  assert.ok(existsSync(join(REPO, 'trial', 'REPORT-phase4.md')), 'trial/REPORT-phase4.md should exist');
  const r = await run(process.execPath, [REPORT, '--check'], { env: defaults() });
  assert.equal(lastLine(r.stdout), 'report: 20 cells, every metric filled', tail(r));
  assert.equal(r.status, 0);
});
