// Goal and the bar (spec.md § Goal and the bar): the npm scripts the bar names, run from the top of the repo.
// Needs network, /home/claude/.stepper-venv, the stepper checkout and the browser. accept:ui installs into the
// real stepper checkout, so it runs under the same lock as every other test that drives the stepper.
// (`npm run accept:backend` printing `27 passed, 0 failed` is checked with Story 5, beside target.json.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LONG, lastLine, out, run, withStepperLock } from './helpers.mjs';

// - `npm run accept:ui` exits 0 and its last line is `accept:ui: 6 workflows passed, 0 failed, <S> screenshots`
//   (five targets; inventory now has two workflows, the new one checks archiving in the UI and over HTTP).
test('bar: npm run accept:ui exits 0 with "accept:ui: 6 workflows passed, 0 failed, <S> screenshots"', LONG, async () => {
  const r = await withStepperLock(() => run('npm', ['run', '--silent', 'accept:ui']));
  assert.match(lastLine(r.stdout), /^accept:ui: 6 workflows passed, 0 failed, \d+ screenshots$/, `last line:\n${out(r).slice(-4000)}`);
  assert.equal(r.status, 0, 'npm run accept:ui should exit 0');
});

// - `npm run accept:regen` exits 0 and its last line starts `accept:regen: ok` (generate, edit the custom file,
//   add a field to the spec, regenerate: the edit is kept, the app builds and its tests pass, and the changed files
//   are exactly the generated files the spec change explains).
test('bar: npm run accept:regen exits 0 and its last line starts "accept:regen: ok"', LONG, async () => {
  const r = await run('npm', ['run', '--silent', 'accept:regen']);
  assert.ok(lastLine(r.stdout).startsWith('accept:regen: ok'), `last line should start "accept:regen: ok":\n${out(r).slice(-4000)}`);
  assert.equal(r.status, 0, 'npm run accept:regen should exit 0');
});
