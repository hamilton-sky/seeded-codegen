// Story 6: Read the phase 4 report
// report.mjs runs on a temporary PHASE4_RESULTS holding 20 results shaped as spec.md § Interfaces gives them
// (one with screenshots, two budget_stop, one with an estimated cost, one with null cache counts), with
// --report <tmp>/doc/sub/REPORT.md, so the screenshot links must be relative: ../../res/screenshots/<cell>/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEGIN, CELLS, END, LONG, PNG_BYTES, REPORT, REPORT_HEADINGS, block, cpSync, deletePath, existsSync, headings, join,
  lastLine, makeResult, mkdirSync, node, out, readFileSync, readJson, rmSync, snapshot, tail, tempDir, withProse,
  writeFileSync, writeJson,
} from './helpers.mjs';

const SHOT_CELL = 'plain-haiku-todo';
const SHOTS = ['todos-list-light.png', 'todos-list-dark.png'];

/** Accessors for a report setup rooted at `root` (res/ is PHASE4_RESULTS, doc/sub/REPORT.md the report). */
function at(root) {
  const results = join(root, 'res');
  const reportPath = join(root, 'doc', 'sub', 'REPORT.md');
  const s = {
    root, results, reportPath,
    report: (args) => node(REPORT, [...args, '--report', reportPath], { env: { PHASE4_RESULTS: results } }),
    text: () => readFileSync(reportPath, 'utf8'),
    all: () => readJson(join(results, 'all-runs.json')),
    setAll: (all) => {
      writeJson(join(results, 'all-runs.json'), all);
      for (const r of all) writeJson(join(results, 'runs', `${r.cell}.json`), r);
    },
    edit: (cell, fn) => { const all = s.all(); fn(all.find((r) => r.cell === cell)); s.setAll(all); },
  };
  return s;
}

/** 20 results in a fresh PHASE4_RESULTS. */
function setup({ estimated = true } = {}) {
  const s = at(tempDir('p4-report-'));
  const all = CELLS.map((cell) => {
    if (cell === 'plain-opus-blog' || cell === 'seeded-opus-inventory') return makeResult(cell, { status: 'budget_stop' });
    const o = {};
    if (cell === SHOT_CELL) {
      o.screenshots = { ok: false, ran: true, taken: 2, expected: 12, files: SHOTS.map((f) => `screenshots/${SHOT_CELL}/${f}`), reason: '2 of 12 taken' };
    }
    if (cell === 'seeded-opus-blog' && estimated) o.costEstimated = true;
    if (cell === 'seeded-haiku-todo') o.tokens = { input: 5000, output: 1200, cacheRead: null, cacheCreation: null };
    return makeResult(cell, o);
  });
  s.setAll(all);
  mkdirSync(join(s.results, 'screenshots', SHOT_CELL), { recursive: true });
  for (const f of SHOTS) writeFileSync(join(s.results, 'screenshots', SHOT_CELL, f), PNG_BYTES);
  mkdirSync(join(s.root, 'doc', 'sub'), { recursive: true });
  return s;
}

/** setup(), then --write (asserted). */
async function written(opts) {
  const s = setup(opts);
  const w = await s.report(['--write']);
  assert.equal(w.status, 0, `report.mjs --write should exit 0:\n${tail(w)}`);
  assert.ok(existsSync(s.reportPath), '--write should create the report');
  return s;
}

/** written(), then prose under the headings that want it. */
async function prepared(opts) {
  const s = await written(opts);
  writeFileSync(s.reportPath, withProse(s.text()));
  return s;
}

/** A copy of a prepared setup, to break one thing in. */
function clone(s) {
  const root = tempDir('p4-report-copy-');
  cpSync(s.root, root, { recursive: true });
  return at(root);
}

async function assertCheckFails(s, what, names = []) {
  const r = await s.report(['--check']);
  assert.equal(r.status, 1, `${what}: --check should exit 1:\n${tail(r)}`);
  assert.ok(!out(r).includes('report: 20 cells, every metric filled'), `${what}: --check should not claim every metric is filled`);
  for (const n of names) assert.ok(out(r).includes(n), `${what}: --check should name ${JSON.stringify(n)}:\n${tail(r, 2000)}`);
}

// - [ ] `trial/REPORT-phase4.md` has these level-2 headings, in this order: `## Verdict`, `## Results`,
//       `## Out-of-coverage handling (inventory)`, `## Cleanup needed`, `## What the numbers leave out`,
//       `## Reproduce`. The verdict is written in the manner of `trial/REPORT.md`.
test('--write creates a missing report with the six level-2 headings in order and the markers under Results', LONG, async () => {
  const s = setup();
  assert.ok(!existsSync(s.reportPath));
  const r = await s.report(['--write']);
  assert.equal(r.status, 0, tail(r));
  const text = s.text();
  assert.deepEqual(headings(text), REPORT_HEADINGS);
  const results = text.indexOf('## Results');
  const next = text.indexOf('## Out-of-coverage handling (inventory)');
  const b = text.indexOf(BEGIN);
  const e = text.indexOf(END);
  assert.ok(results < b && b < e && e < next, 'the generated block sits under ## Results, between the markers');
});

// - [ ] Under `## Results`, between the lines `<!-- phase4:tables:begin -->` and `<!-- phase4:tables:end -->`,
//       sits the generated block: a per-arm and per-model table (workflows passed, acceptance passed, fits the
//       stack, cost, time, tokens, retries; a cost that includes an estimated one is marked `(est.)`), a
//       per-cell table with a screenshots column and `(est.)` on an estimated cost, and the inventory
//       out-of-coverage table. The screenshots column: when the result's `screenshots.taken` is above 0, a
//       link `[<taken> of <expected>](<rel>/screenshots/<cell>/)`, where `<rel>` is the path from the
//       report file's own folder to `PHASE4_RESULTS` (POSIX separators, ...); when `taken` is 0 or
//       `screenshots` is `null` (...), the plain text `no screenshots` with no link. The driver
//       creates `screenshots/<cell>/` only when it copies at least one PNG into it, so no empty folder is ever
//       linked or committed. `node trial/phase4/report.mjs --write` writes that block from
//       `all-runs.json` and nothing outside it; when the file is missing it creates it with the six headings
//       and empty prose.
test('the screenshots column links "[<taken> of <expected>](<rel>/screenshots/<cell>/)" relative to the report\'s folder', LONG, async () => {
  const s = await prepared();
  const b = block(s.text());
  assert.ok(b, 'the report should have the generated block');
  assert.ok(b.includes(`[2 of 12](../../res/screenshots/${SHOT_CELL}/)`), `the block should link [2 of 12](../../res/screenshots/${SHOT_CELL}/):\n${b.slice(0, 3000)}`);
});

test('a cell with no screenshots (taken 0, or screenshots null) shows "no screenshots" and no link', LONG, async () => {
  const s = await prepared();
  const b = block(s.text()) ?? '';
  for (const cell of CELLS.filter((c) => c !== SHOT_CELL)) {
    assert.ok(!b.includes(`screenshots/${cell}/`), `${cell} has no screenshots and should get no link`);
  }
  const count = b.split('no screenshots').length - 1;
  assert.ok(count >= CELLS.length - 1, `"no screenshots" should appear for each of the 19 cells without; it appears ${count} times`);
});

test('a cost that includes an estimated one is marked (est.), and none is marked without one', LONG, async () => {
  const s = await prepared();
  assert.ok((block(s.text()) ?? '').includes('(est.)'), 'an estimated cost should be marked (est.)');
  const plain = await prepared({ estimated: false });
  const b = block(plain.text());
  assert.ok(b, 'the report should have the generated block');
  assert.ok(!b.includes('(est.)'), 'no cost is estimated, so nothing is marked (est.)');
});

test('the generated block has the per-arm-and-model, per-cell and inventory out-of-coverage tables', LONG, async () => {
  const s = await prepared();
  const b = block(s.text()) ?? '';
  const tables = b.split('\n').filter((l) => /^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(l)).length;
  assert.ok(tables >= 3, `three markdown tables (header rules) expected; found ${tables}`);
  for (const handling of ['implemented', 'plain', 'not run']) assert.ok(b.includes(handling), `the out-of-coverage table should show "${handling}"`);
});

test('--write writes the block from all-runs.json and nothing outside it', LONG, async () => {
  const s = await prepared();
  const before = s.text();
  const outside = (t) => [t.slice(0, t.indexOf(BEGIN)), t.slice(t.indexOf(END))];
  const resultsBefore = snapshot(s.results);
  s.edit('seeded-haiku-books', (r) => { r.costUsd = 3.21; });
  const resultsEdited = snapshot(s.results);
  const r = await s.report(['--write']);
  assert.equal(r.status, 0, tail(r));
  const after = s.text();
  assert.deepEqual(outside(after), outside(before), 'nothing outside the block changes');
  assert.notEqual(block(after), block(before), 'the block follows all-runs.json');
  assert.ok(block(after).includes('3.21'), 'the new cost is in the block');
  assert.deepEqual(snapshot(s.results), resultsEdited, '--write writes nothing under PHASE4_RESULTS');
  assert.notDeepEqual(resultsEdited, resultsBefore);
});

// - [ ] `node trial/phase4/report.mjs --check` exits 1, naming each problem, when the block differs from what
//       `--write` would write, fewer than 20 results exist, a metric of a result is missing or `null` where
//       the metrics table in § Interfaces does not allow it (...), a result has `infra: true` (the judge could
//       not run), a link in the generated block whose target, resolved against the report file's own folder,
//       does not exist or (for a screenshot link) is a folder with no `.png` in it, a file listed in a
//       result's `screenshots.files` that does not exist under `PHASE4_RESULTS`, a heading is missing, or the
//       prose under `## Verdict`, `## Out-of-coverage handling (inventory)`, `## Cleanup needed` or
//       `## What the numbers leave out` is empty; else it prints `report: 20 cells, every metric filled`.
test('--check prints "report: 20 cells, every metric filled" and exits 0 when every check holds', LONG, async () => {
  const s = await prepared();
  const r = await s.report(['--check']);
  assert.equal(lastLine(r.stdout), 'report: 20 cells, every metric filled', tail(r));
  assert.equal(r.status, 0);
});

test('--check fails when the block differs from what --write would write', LONG, async () => {
  const s = clone(await prepared());
  s.edit('plain-opus-todo', (r) => { r.costUsd = 9.87; });
  await assertCheckFails(s, 'a stale block');
});

test('--check fails when fewer than 20 results exist', LONG, async () => {
  const s = clone(await prepared());
  s.setAll(s.all().filter((r) => r.cell !== 'seeded-opus-todo'));
  rmSync(join(s.results, 'runs', 'seeded-opus-todo.json'), { force: true });
  await s.report(['--write']);
  await assertCheckFails(s, '19 results', ['19']);
});

test('--check names "<cell>: <field> missing" for a missing metric or a null one the table does not allow', LONG, async () => {
  for (const [cell, field, how] of [
    ['seeded-haiku-books', 'turns', 'delete'],
    ['plain-opus-contacts', 'seconds', 'null'],
    ['seeded-haiku-books', 'retries', 'null'],
    ['plain-haiku-books', 'fits.build.ok', 'delete'],
    ['seeded-opus-books', 'tokens.input', 'null'],
    ['plain-haiku-inventory', 'outOfCoverage.handling', 'delete'],
    ['plain-opus-blog', 'status', 'delete'],
  ]) {
    const s = clone(await prepared());
    s.edit(cell, (r) => {
      if (how === 'delete') deletePath(r, field);
      else { const parts = field.split('.'); let o = r; for (const p of parts.slice(0, -1)) o = o[p]; o[parts.at(-1)] = null; }
    });
    await s.report(['--write']);
    await assertCheckFails(s, `${cell} ${field} ${how}`, [`${cell}: ${field} missing`]);
  }
});

test('--check allows the nulls the metrics table allows: plain retries, absent cache counts, a budget_stop cell', LONG, async () => {
  const s = await prepared();
  const all = s.all();
  assert.equal(all.find((r) => r.cell === 'plain-haiku-todo').retries, null);
  assert.equal(all.find((r) => r.cell === 'seeded-haiku-todo').tokens.cacheRead, null);
  assert.equal(all.find((r) => r.cell === 'plain-opus-blog').status, 'budget_stop');
  const r = await s.report(['--check']);
  assert.equal(r.status, 0, `these nulls are allowed:\n${tail(r)}`);
});

test('--check fails when a result has infra: true', LONG, async () => {
  const s = clone(await prepared());
  s.edit('seeded-haiku-contacts', (r) => { r.infra = true; });
  await s.report(['--write']);
  await assertCheckFails(s, 'infra: true', ['seeded-haiku-contacts']);
});

test('--check fails when a screenshot link points at a folder with no .png in it', LONG, async () => {
  const s = clone(await prepared());
  for (const f of SHOTS) rmSync(join(s.results, 'screenshots', SHOT_CELL, f));
  await assertCheckFails(s, 'a linked folder with no PNG');
});

test('--check fails when a file listed in screenshots.files does not exist under PHASE4_RESULTS', LONG, async () => {
  const s = clone(await prepared());
  s.edit(SHOT_CELL, (r) => { r.screenshots.files.push(`screenshots/${SHOT_CELL}/todos-new-light.png`); });
  await s.report(['--write']);
  await assertCheckFails(s, 'a listed file that does not exist', ['todos-new-light.png']);
});

test('--check fails when a heading is missing', LONG, async () => {
  const s = clone(await prepared());
  writeFileSync(s.reportPath, s.text().replace('## What the numbers leave out', 'What the numbers leave out'));
  await assertCheckFails(s, 'a missing heading', ['What the numbers leave out']);
});

test('--check fails when the prose under a heading that needs it is empty', LONG, async () => {
  for (const h of ['## Verdict', '## Out-of-coverage handling (inventory)', '## Cleanup needed', '## What the numbers leave out']) {
    const s = await written();
    const text = withProse(s.text());
    // Empty the prose under h again: drop the lines between h and the next heading.
    const ls = text.split('\n');
    const i = ls.findIndex((l) => l.trim() === h);
    const j = ls.findIndex((l, k) => k > i && /^## /.test(l));
    writeFileSync(s.reportPath, [...ls.slice(0, i + 1), '', ...ls.slice(j)].join('\n'));
    await assertCheckFails(s, `empty prose under ${h}`, [h.replace(/^## /, '')]);
  }
});

// - [ ] The text under `## Cleanup needed` contains the words `estimated by reading` (`--check` fails without
//       them): the line counts are estimates, not measurements.
test('--check fails when the text under ## Cleanup needed lacks the words "estimated by reading"', LONG, async () => {
  const s = await written();
  const base = s.text();
  writeFileSync(s.reportPath, withProse(base, { cleanup: 'About 40 lines of the plain apps need cleaning up.' }));
  await assertCheckFails(s, 'no "estimated by reading"');
  writeFileSync(s.reportPath, withProse(base, { cleanup: 'About 40 lines of the plain apps need cleaning up, estimated by reading the diffs.' }));
  const ok = await s.report(['--check']);
  assert.equal(ok.status, 0, `with the words, --check passes:\n${tail(ok)}`);
});
