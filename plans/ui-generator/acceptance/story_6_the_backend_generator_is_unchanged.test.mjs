// Story 6: The backend generator is unchanged
// Needs network: the CLI runs `npm install`; accept:backend generates and tests every wired target.
// Each check holds Phase 1 to its old behaviour once the UI generator is in place: a --ui generation of the
// same spec must exist next to it, so a repo without the feature cannot pass them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  BLOG_SPEC, ENV, LONG, assertPhase1Files, generatePlain, lastLine, out, run, uiApp,
} from './helpers.mjs';

// - [ ] `npm run accept:backend` prints `27 passed, 0 failed` and exits 0.
test('with the UI generator in place, npm run accept:backend prints "27 passed, 0 failed" and exits 0', LONG, async () => {
  const ui = await uiApp(BLOG_SPEC, 'blog');
  assert.ok(existsSync(join(ui.dir, 'src', 'web')), 'the UI generator should be in place (--ui writes src/web/)');
  const r = await run('npm', ['run', 'accept:backend'], { env: ENV });
  assert.equal(r.status, 0, `npm run accept:backend should exit 0:\n${out(r).slice(-4000)}`);
  assert.equal(lastLine(r.stdout), '27 passed, 0 failed');
});

// - [ ] `node dist/backend/build.js <spec> <outDir>` without `--ui` writes the same files as before this
//       feature (no `src/web/`, no `vendor/`, no `stepper-site/`).
test('without --ui the CLI writes the same files as Phase 1: no src/web/, no vendor/, no stepper-site/', LONG, async () => {
  const ui = await uiApp(BLOG_SPEC, 'blog');
  for (const f of ['src/web', 'vendor', 'stepper-site']) assert.ok(existsSync(join(ui.dir, f)), `with --ui the app should hold ${f}/`);
  const plain = await generatePlain(BLOG_SPEC);
  for (const f of ['src/web', 'vendor', 'stepper-site', 'ui-pages.json', 'tsconfig.web.json', 'vite.config.ts']) {
    assert.ok(!existsSync(join(plain.dir, f)), `without --ui the app should not hold ${f}`);
  }
  assertPhase1Files(plain.dir, 'blog');
  assert.equal(plain.stdout.trim(), `ok: 2 resources, strict tsc clean, generated tests passed -> ${plain.dir}`);
});
