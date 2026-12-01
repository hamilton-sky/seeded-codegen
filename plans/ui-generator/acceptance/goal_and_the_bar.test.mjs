// Goal and the bar (spec.md § Goal and the bar), with Happy path step 5.
// Needs network, /home/claude/.stepper-venv, the stepper checkout at its default STEPPER_DIR and the browser.
// Runs the whole `npm run accept:ui` once (slow: five apps, every target workflow, every screenshot).
// `npm run accept:backend` still printing `27 passed, 0 failed` is story_6_the_backend_generator_is_unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENV, LONG, REPO, STEPPER_REAL, TARGETS, gitStatus, lastLine, lines, out, readJson, run, withStepperLock,
} from './helpers.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const workflowsOf = (t) => {
  const d = join(REPO, 'targets', t, 'workflows');
  return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.json')) : [];
};

function uiPagesOf(t) {
  const root = join(REPO, 'out', 'accept-ui', t);
  if (!existsSync(root)) return null;
  const hit = readdirSync(root, { recursive: true }).map(String).find((f) => f.endsWith('ui-pages.json') && !f.includes('node_modules'));
  return hit ? readJson(join(root, hit)) : null;
}

// **The bar.** `npm run accept:ui` exits 0: for all five targets (todo, books, contacts, inventory, blog)
// every stepper workflow passes with healing off and every step reports it acted (no step `failed`, `healed`
// or `skipped`), a screenshot exists for every generated page in light and dark mode under
// `out/screenshots/<target>/`, every generated app passes strict `tsc` and its generated tests; and
// `npm run accept:backend` still prints `27 passed, 0 failed`.
// Happy path 5. `npm run accept:ui` → for each target: generate, install into the stepper checkout, run the target's
//    workflows with healing off against a fresh app each, take light and dark screenshots of every page,
//    remove the installed files → `accept:ui: <W> workflows passed, 0 failed, <S> screenshots`, exit 0.
test('npm run accept:ui exits 0 with every workflow of all five targets passed and every page screenshotted in light and dark', LONG, () => withStepperLock(async () => {
  const before = gitStatus(STEPPER_REAL);
  const r = await run('npm', ['run', 'accept:ui'], { env: ENV });
  assert.equal(r.status, 0, `npm run accept:ui should exit 0:\n${out(r).slice(-6000)}`);
  let totalW = 0;
  let totalS = 0;
  for (const t of TARGETS) {
    const w = workflowsOf(t).length;
    assert.ok(w > 0, `targets/${t}/workflows/ should hold workflows`);
    const pages = uiPagesOf(t);
    assert.ok(pages && Array.isArray(pages.pages) && pages.pages.length > 0, `out/accept-ui/${t}/ should hold the app's ui-pages.json`);
    const s = pages.pages.length * 2;
    assert.ok(lines(r.stdout).includes(`${t}: ${w} workflows passed, 0 failed, ${s} screenshots`),
      `accept:ui should print "${t}: ${w} workflows passed, 0 failed, ${s} screenshots"; got:\n${r.stdout.slice(-4000)}`);
    for (const p of pages.pages) {
      for (const theme of ['light', 'dark']) {
        const f = join(REPO, 'out', 'screenshots', t, `${p.resource}-${p.page}-${theme}.png`);
        assert.ok(existsSync(f), `${f} should exist`);
        assert.ok(readFileSync(f).subarray(0, 8).equals(PNG), `${f} should be a PNG`);
      }
    }
    totalW += w;
    totalS += s;
  }
  assert.equal(lastLine(r.stdout), `accept:ui: ${totalW} workflows passed, 0 failed, ${totalS} screenshots`);
  assert.equal(gitStatus(STEPPER_REAL), before, 'accept:ui should leave the stepper checkout as it found it');
}));
