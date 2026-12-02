// Story 9: Run 2 and its report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import {
  ALL_TARGETS, MIN, OLD_TARGETS, NEW_TARGETS, REPO, REPORT, existsSync, join, lines, node, readFileSync, readJson,
  startOrder, tail,
} from './helpers.mjs';

const RESULTS = join(REPO, 'trial', 'results-phase4-run2');
const REPORT_MD = join(REPO, 'trial', 'REPORT-phase4-run2.md');
const CELLS = startOrder(ALL_TARGETS);
const allRuns = () => {
  assert.ok(existsSync(join(RESULTS, 'all-runs.json')), 'trial/results-phase4-run2/all-runs.json should exist');
  return readJson(join(RESULTS, 'all-runs.json'));
};
const report = () => {
  assert.ok(existsSync(REPORT_MD), 'trial/REPORT-phase4-run2.md should exist');
  return readFileSync(REPORT_MD, 'utf8');
};
/** The text under a level-2 heading, up to the next one. */
const section = (text, heading) => {
  const ls = lines(text);
  const at = ls.findIndex((l) => l.trim() === heading);
  assert.ok(at >= 0, `the report should have ${heading}`);
  const end = ls.findIndex((l, i) => i > at && /^## /.test(l));
  return ls.slice(at + 1, end < 0 ? undefined : end).join('\n');
};

// - [ ] The driver ran into a fresh `PHASE4_RUNS` (`/home/claude/trial-phase4-run2`) with `PHASE4_MAX_TOTAL_USD=50` and
//       `PHASE4_RESULTS=trial/results-phase4-run2`. Cells start in the order todo, books, contacts, inventory, blog,
//       booking, orders, projects. Within a target the order is plain-haiku, seeded-haiku, plain-opus, seeded-opus.
test('the 32 cells ran in the start order, within $50, into trial/results-phase4-run2', () => {
  const all = allRuns();
  assert.deepEqual(all.map((r) => r.cell).sort(), [...CELLS].sort(), 'one result per cell, 32 in all');
  const spent = all.reduce((s, r) => s + (Number(r.costUsd) || 0), 0);
  assert.ok(spent <= 50 + 1e-9, `the run spent $${spent.toFixed(2)}, more than $50`);
  // A cell the harness had to run again (its earlier attempt kept aside in a dot-folder such as
  // .restart-killed-<date>/runs/ or .harness-race-<date>/runs/, and named in the report) started late by design, so
  // the order is checked on the other cells. Cells run side by side, and a runner stamps startedAt itself once
  // spawned, so a cell may stamp up to 30 s before the one dispatched just ahead of it.
  const rerun = new Set();
  for (const d of readdirSync(RESULTS).filter((n) => n.startsWith('.'))) {
    const runs = join(RESULTS, d, 'runs');
    if (existsSync(runs)) for (const f of readdirSync(runs)) if (f.endsWith('.json')) rerun.add(f.slice(0, -'.json'.length));
  }
  assert.ok(rerun.size <= 6, `at most the 6 documented reruns may be set aside; found ${[...rerun].join(', ')}`);
  for (const c of rerun) assert.ok(report().includes(c), `the report should name the rerun cell ${c}`);
  const at = new Map(all.filter((r) => !rerun.has(r.cell) && typeof r.startedAt === 'string' && r.startedAt)
    .map((r) => [r.cell, Date.parse(r.startedAt)]));
  const inOrder = CELLS.filter((c) => at.has(c));
  assert.ok(inOrder.length >= CELLS.length - 6, `only ${inOrder.length} cells have a start time outside the reruns`);
  const SKEW_MS = 30_000;
  const late = inOrder.flatMap((c, i) => inOrder.slice(i + 1).filter((d) => at.get(d) < at.get(c) - SKEW_MS).map((d) => `${d} before ${c}`));
  assert.deepEqual(late, [], 'cells started in the start order');
  const rep = report();
  assert.ok(rep.includes('/home/claude/trial-phase4-run2'), 'the report should say the run used PHASE4_RUNS=/home/claude/trial-phase4-run2');
  assert.ok(rep.includes('PHASE4_MAX_TOTAL_USD=50'), 'the report should say the run used PHASE4_MAX_TOTAL_USD=50');
  assert.ok(rep.includes('PHASE4_RESULTS=trial/results-phase4-run2'), 'the report should say the run used PHASE4_RESULTS=trial/results-phase4-run2');
});

// - [ ] `trial/results-phase4-run2/` was committed after a secret scan.
test('trial/results-phase4-run2/ is committed, and holds no secret', () => {
  const ls = spawnSync('git', ['-C', REPO, 'ls-tree', '-r', '--name-only', 'HEAD', 'trial/results-phase4-run2'], { encoding: 'utf8' });
  const files = ls.stdout.split('\n').filter(Boolean);
  assert.ok(files.includes('trial/results-phase4-run2/all-runs.json'), 'all-runs.json should be committed');
  for (const c of CELLS) assert.ok(files.includes(`trial/results-phase4-run2/runs/${c}.json`), `runs/${c}.json should be committed`);
  const secrets = [/sk-ant-[A-Za-z0-9_-]{20,}/, /\bghp_[A-Za-z0-9]{30,}/, /\bgithub_pat_[A-Za-z0-9_]{30,}/, /\bAKIA[0-9A-Z]{16}\b/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bxox[abprs]-[A-Za-z0-9-]{10,}/];
  const hits = [];
  for (const f of files) {
    const text = spawnSync('git', ['-C', REPO, 'show', `HEAD:${f}`], { encoding: 'latin1', maxBuffer: 256 << 20 }).stdout;
    for (const re of secrets) if (re.test(text)) hits.push(`${f}: ${re}`);
  }
  assert.deepEqual(hits, [], `secrets in the committed results:\n${hits.join('\n')}`);
});

// - [ ] `trial/REPORT-phase4-run2.md`:
//       - has every metric filled;
//       - lists each run 1 finding under `## Fixes since run 1` as fixed (where) or explained (why);
//       - compares the five old targets with run 1;
//       - reports the complex targets, including which seeded cells needed custom files and whether those worked.
test('the report has every metric filled', { timeout: 10 * MIN }, async () => {
  report();
  const r = await node(REPORT, ['--check', '--report', 'trial/REPORT-phase4-run2.md', '--compare', 'trial/results-phase4/all-runs.json'],
    { env: { PHASE4_RESULTS: 'trial/results-phase4-run2' }, timeoutMs: 5 * MIN });
  assert.equal(r.status, 0, tail(r));
  assert.ok(lines(r.stdout).includes('report: 32 cells, every metric filled'), r.stdout);
});

test('the report lists each run 1 finding under ## Fixes since run 1 as fixed or explained', () => {
  const s = section(report(), '## Fixes since run 1');
  const items = lines(s).filter((l) => /^(\s{0,3})([-*]|\d+\.) /.test(l) && !/^\s{2,}/.test(l));
  assert.ok(items.length >= 8, `the section should list the run 1 findings one by one; found ${items.length}`);
  const unmarked = items.filter((l) => !/\bfixed\b|\bexplained\b/i.test(l));
  assert.deepEqual(unmarked, [], 'each finding should say fixed (where) or explained (why)');
  for (const [what, re] of [
    ['inventory\'s `delta`', /\bdelta\b/], ['the 204 of a delete', /\b204\b/], ['the harness liveness on GET /', /liveness|startApp|readyPath|GET \//i],
    ['the contract\'s counter example', /counter/i], ['full page loads', /page load|location/i], ['the dark colours', /dark/i],
    ['hooks.ts for the seeded model', /hooks\.ts/], ['the HttpError import', /HttpError/], ['the driver lock re-check', /lock/i],
    ['the null-pid marker', /pid/i], ['the log stream error', /\blog\b/i], ['the judge refusal\'s first line', /first line|refusal/i],
    ['the run-seeded stdout cut note', /stdout/i],
  ]) assert.match(s, re, `## Fixes since run 1 should cover ${what}`);
});

test('the report compares the five old targets with run 1', () => {
  const s = section(report(), '## Compared with run 1');
  assert.ok(s.replace(/<!--[\s\S]*?-->/g, '').trim().length > 0, 'the section should have prose');
  for (const t of OLD_TARGETS) assert.match(report(), new RegExp(`\\b${t}\\b`));
  assert.match(report(), /### Compared with run 1/, 'the generated comparison table should be there');
});

test('the report reports the complex targets, which seeded cells needed custom files and whether they worked', () => {
  const s = section(report(), '## Complex targets');
  for (const t of NEW_TARGETS) assert.match(s, new RegExp(`\\b${t}\\b`), `## Complex targets should report ${t}`);
  assert.match(s, /custom/i, 'it should say which seeded cells needed custom files');
  for (const t of NEW_TARGETS) assert.match(s, new RegExp(`seeded-(haiku|opus)-${t}|seeded[^\\n]*${t}|${t}[^\\n]*seeded`, 'i'), `it should name the seeded cells of ${t}`);
});

// - [ ] `README.md` links the new report beside run 1's.
test('README.md links the run 2 report beside run 1\'s', () => {
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8');
  assert.match(readme, /\]\((\.\/)?trial\/REPORT-phase4-run2\.md\)/, 'README.md should link trial/REPORT-phase4-run2.md');
  assert.match(readme, /\]\((\.\/)?trial\/REPORT-phase4\.md\)/, 'README.md should still link run 1\'s report');
});

// - [ ] Run 2's PR merges only once CI (`.github/workflows/ci.yml`) is green on it.
// Not tested: CI's verdict on a PR is not something a test in the repo can read.
