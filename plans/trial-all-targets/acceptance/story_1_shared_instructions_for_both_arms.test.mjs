// Story 1: Shared instructions for both arms
// The two documents are read as files. "fails the unit tests" is checked by changing a copy of this checkout and
// running the commands.md Test command's test step there: unchanged, the copy's unit tests pass; changed as the
// criterion says, they fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HOUSE_STACK, LONG, REPO, UI_CONTRACT, createRequireDist, dist, existsSync, join, lines, mutableCopy, readFileSync,
  readText, refSpec, renderedUiPackage, repoCopy, tail, unitTests, wiredTargets, writeFileSync,
} from './helpers.mjs';

const houseStack = () => readText(HOUSE_STACK, 'trial/phase4/HOUSE-STACK.md');
const uiContract = () => readText(UI_CONTRACT, 'trial/phase4/UI-CONTRACT.md');

/** True when some line of text holds every one of the given strings. */
const onOneLine = (text, ...parts) => lines(text).some((l) => parts.every((p) => (p instanceof RegExp ? p.test(l) : l.includes(p))));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A package name as a token of its own (not part of @types/<name> or <name>-dom). */
const pkg = (name) => new RegExp(`(?<![\\w@/.-])${esc(name)}(?![\\w/-])`);

// - [ ] `trial/phase4/HOUSE-STACK.md` exists and tells an agent how a house-stack app is laid out: Node 22;
//       Express, zod, drizzle-orm on an embedded PGlite database built from drizzle-kit migrations at start;
//       React 19 + Vite with panel-frame-ui installed from `vendor/panel-frame-ui-0.2.5-e7c7820.tgz` in the app
//       folder; the scripts `start`, `test`, `typecheck` and `build`; the server on `PORT` answering the API at
//       the root and the UI under `/ui/`, with `/` redirecting to `/ui/`. It says in so many words that the
//       judge runs `npm run build` once and then `npm start`, which must serve the built UI (as a generated
//       app serves `dist/web/`), so an app is never judged on a UI it builds only at some other time.
test('HOUSE-STACK.md exists and tells an agent how a house-stack app is laid out', () => {
  const doc = houseStack();
  for (const [what, re] of [
    ['Node 22', /Node(\.js)?\s*22/i], ['Express', /express/i], ['zod', /\bzod\b/], ['drizzle-orm', /drizzle-orm/],
    ['PGlite', /pglite/i], ['drizzle-kit', /drizzle-kit/], ['migrations', /migration/i], ['React 19', /React\s*19/],
    ['Vite', /\bVite\b/i], ['the panel-frame-ui tarball path', /vendor\/panel-frame-ui-0\.2\.5-e7c7820\.tgz/],
    ['the start script', /\bstart\b/], ['the test script', /\btest\b/], ['the typecheck script', /\btypecheck\b/],
    ['the build script', /\bbuild\b/], ['PORT', /\bPORT\b/], ['the UI under /ui/', /\/ui\//], ['the redirect from / to /ui/', /redirect/i],
  ]) assert.match(doc, re, `HOUSE-STACK.md should say ${what}`);
});

test('HOUSE-STACK.md says the judge runs npm run build once and then npm start, which serves the built UI', () => {
  const doc = houseStack();
  assert.match(doc, /npm run build/, 'HOUSE-STACK.md should name `npm run build`');
  assert.match(doc, /npm start/, 'HOUSE-STACK.md should name `npm start`');
  assert.match(doc, /dist\/web/, 'HOUSE-STACK.md should say a generated app serves dist/web/');
  assert.match(doc, /judge/i, 'HOUSE-STACK.md should say what the judge runs');
  const i = doc.indexOf('npm run build');
  assert.ok(i >= 0 && doc.indexOf('npm start', i) > i, 'HOUSE-STACK.md should say `npm run build` first, then `npm start`');
});

// - [ ] `HOUSE-STACK.md` matches what the generator writes for a `--ui` app, backend and UI alike: every
//       dependency and dev dependency, with its exact version, and every script, with its exact command, of
//       both `PACKAGE` (`dist/backend/render.js`, the backend) and the `package.json` that `renderWeb`
//       (`dist/web/render.js`) writes for a `--ui` app (`PACKAGE_UI`: ...). panel-frame-ui is covered by its
//       tarball name `panel-frame-ui-0.2.5-e7c7820.tgz`. A wrong version, a missing package or a wrong script
//       command in `HOUSE-STACK.md` fails the unit tests.
test('HOUSE-STACK.md gives every dependency of PACKAGE and of the --ui package.json with its exact version', () => {
  const doc = houseStack();
  const missing = [];
  for (const p of [dist('backend/render.js').PACKAGE, renderedUiPackage()]) {
    for (const deps of [p.dependencies, p.devDependencies]) {
      for (const [name, version] of Object.entries(deps ?? {})) {
        if (name === 'panel-frame-ui') {
          if (!doc.includes('panel-frame-ui-0.2.5-e7c7820.tgz')) missing.push('panel-frame-ui (its tarball name)');
          continue;
        }
        if (!onOneLine(doc, pkg(name), version)) missing.push(`${name} ${version}`);
      }
    }
  }
  assert.deepEqual([...new Set(missing)], [], 'each package should appear with its exact version on one line of HOUSE-STACK.md');
});

test('HOUSE-STACK.md gives every script of PACKAGE and of the --ui package.json with its exact command', () => {
  const doc = houseStack();
  const missing = [];
  for (const p of [dist('backend/render.js').PACKAGE, renderedUiPackage()]) {
    for (const [name, command] of Object.entries(p.scripts)) {
      // The command as written, or as it reads inside a JSON string (quotes escaped).
      const nameRe = new RegExp(`(?<![\\w:-])${esc(name)}(?![\\w:-])`);
      const asJson = JSON.stringify(command).slice(1, -1);
      if (!onOneLine(doc, nameRe, command) && !onOneLine(doc, nameRe, asJson)) missing.push(`${name}: ${command}`);
    }
  }
  assert.deepEqual([...new Set(missing)], [], 'each script should appear with its exact command on one line of HOUSE-STACK.md');
});

/** Asserts the copy's unit tests pass unchanged (so a failure after a change is that change's doing). */
async function assertCopyPasses() {
  const r = await unitTests(repoCopy());
  assert.equal(r.status, 0, `the unit tests should pass in an unchanged copy of the checkout:\n${tail(r)}`);
}

/** Applies `change` (text -> text) to `rel` in a fresh copy and asserts the copy's unit tests now fail. */
async function assertChangeFails(rel, change, what) {
  const dir = mutableCopy();
  const p = join(dir, rel);
  assert.ok(existsSync(p), `${rel} should exist`);
  const before = readFileSync(p, 'utf8');
  const after = change(before);
  assert.notEqual(after, before, `${what}: the change should alter ${rel}`);
  writeFileSync(p, after);
  const r = await unitTests(dir);
  assert.notEqual(r.status, 0, `${what}: the unit tests should fail;\n${tail(r, 2000)}`);
}

test('a wrong version, a missing package or a wrong script command in HOUSE-STACK.md fails the unit tests', LONG, async () => {
  houseStack();
  await assertCopyPasses();
  await assertChangeFails('trial/phase4/HOUSE-STACK.md', (t) => t.replaceAll('5.3.0', '5.3.9'), 'express 5.3.0 written as 5.3.9');
  await assertChangeFails('trial/phase4/HOUSE-STACK.md',
    (t) => lines(t).filter((l) => !l.includes('@types/react-dom')).join('\n'), 'every line naming @types/react-dom removed');
  await assertChangeFails('trial/phase4/HOUSE-STACK.md', (t) => t.replaceAll('vite build', 'vite bundle'), 'the build command written as `vite bundle`');
});

// - [ ] `trial/phase4/UI-CONTRACT.md` exists and gives the routes (`/ui/<path>`, `/ui/<path>/new`,
//       `/ui/<path>/<id>`, `/ui/<path>/<id>/edit`), the `data-testid` of every element the generated stepper
//       site's page objects use, written with placeholders (`<path>`, `<field>`, `<action>`, `<id>`), and the
//       behaviour they rely on (loading state, where the browser lands after a create, an edit and a delete,
//       form and field errors, the theme switch the screenshots use).
test('UI-CONTRACT.md exists and gives the four routes', () => {
  const doc = uiContract();
  for (const route of ['/ui/<path>', '/ui/<path>/new', '/ui/<path>/<id>', '/ui/<path>/<id>/edit']) {
    assert.ok(doc.includes(route), `UI-CONTRACT.md should give the route ${route}`);
  }
});

test('UI-CONTRACT.md gives the behaviour the page objects rely on', () => {
  const doc = uiContract();
  for (const [what, re] of [
    ['the loading state (aria-busy)', /aria-busy/], ['where the browser lands after a create', /create/i],
    ['... after an edit', /edit/i], ['... after a delete', /delete/i], ['form errors', /form[^\n]*error|error[^\n]*form/i],
    ['field errors', /field[^\n]*error|error[^\n]*field/i], ['the theme switch (localStorage "panel-frame-theme")', /panel-frame-theme/],
    ['the theme the page shows (data-theme)', /data-theme|dataset\.theme/],
  ]) assert.match(doc, re, `UI-CONTRACT.md should give ${what}`);
});

// - [ ] Every `data-testid` pattern the stepper page objects use (`src/web/render-stepper.ts`,
//       `src/web/stepper-site/*.py`) appears in `UI-CONTRACT.md`; adding one there without adding it to the
//       contract fails the unit tests.
// The patterns, read from those files at the start commit, with the placeholders the criterion above names.
const TESTIDS = [
  '<path>-new', '<path>-filter-<field>', '<path>-pagination', '<path>-submit', '<path>-field-<field>', '<path>-edit',
  '<path>-delete', '<path>-confirm-delete', '<path>-counter-<action>-input', '<path>-counter-<action>-button',
  '<path>-action-<action>', '<path>-alert', '<path>-table', '<path>-row-<id>', '<path>-empty', '<path>-form-error',
  '<path>-detail',
];
test('every data-testid pattern the stepper page objects use appears in UI-CONTRACT.md', () => {
  const doc = uiContract();
  const missing = TESTIDS.filter((id) => !new RegExp(`${esc(id)}(?![\\w-])`).test(doc));
  assert.deepEqual(missing, [], 'UI-CONTRACT.md should give each of these data-testid patterns');
});

test('adding a data-testid to the page objects without adding it to UI-CONTRACT.md fails the unit tests', LONG, async () => {
  uiContract();
  await assertCopyPasses();
  const dir = mutableCopy();
  const py = join(dir, 'src', 'web', 'stepper-site', 'base_page.py');
  writeFileSync(py, readFileSync(py, 'utf8') + [
    '',
    '    async def acceptance_drift_probe(self):',
    '        """A new element the contract does not name."""',
    `        return await self._exists(f"[data-testid='{self.PATH}-acceptance-drift']")`,
    '',
  ].join('\n'));
  // The golden hashes lock renderWeb's output; refresh them in the copy, so only a check of the contract can fail.
  const req = createRequireDist(dir);
  const { buildApiModel } = req('http/generate.js');
  const { renderWeb } = req('web/render.js');
  const goldenPath = join(dir, 'src', 'render-golden.test.json');
  const golden = JSON.parse(readFileSync(goldenPath, 'utf8'));
  const { createHash } = await import('node:crypto');
  for (const stem of Object.keys(golden.specs)) {
    const spec = JSON.parse(readFileSync(join(dir, 'examples', 'http', `${stem}.spec.json`), 'utf8'));
    const web = {};
    for (const [p, text] of renderWeb(buildApiModel(spec), stem)) web[p] = createHash('sha256').update(text).digest('hex');
    golden.specs[stem].web = web;
  }
  writeFileSync(goldenPath, JSON.stringify(golden, null, 2) + '\n');
  const r = await unitTests(dir);
  assert.notEqual(r.status, 0, `a new data-testid <path>-acceptance-drift in base_page.py should fail the unit tests:\n${tail(r, 2000)}`);
});

// - [ ] Neither document is target-specific, by this exact rule, which the unit test checks. Let the target
//       names be the folders under `targets/` that hold a `target.json` and a `workflows/` folder (today
//       `todo`, `books`, `contacts`, `inventory`, `blog`), and the resource paths be every `path` in each such
//       target's reference spec (`targets/<t>/spec.json` when present, else `target.json`'s `spec`; today
//       `todos`, `books`, `contacts`, `items`, `authors`, `posts`). A document fails when it contains (a) a
//       target name as a whole word, case-insensitive; (b) a route built from a resource path: `/<path>`
//       not followed by a letter, digit or `-`; or (c) a testid built from a resource path: `<path>-` at the
//       start of a word (not preceded by a letter, digit or `-`). Field names (`name`, `title`, `body`, ...)
//       are ordinary words and are not checked.
function targetSpecificProblems(text) {
  const names = wiredTargets();
  const paths = [...new Set(names.flatMap((t) => refSpec(t).resources.map((r) => r.path)))];
  const problems = [];
  for (const n of names) if (new RegExp(`(?<![A-Za-z0-9_])${esc(n)}(?![A-Za-z0-9_])`, 'i').test(text)) problems.push(`target name "${n}"`);
  for (const p of paths) {
    if (new RegExp(`/${esc(p)}(?![A-Za-z0-9-])`).test(text)) problems.push(`route "/${p}"`);
    if (new RegExp(`(?<![A-Za-z0-9-])${esc(p)}-`).test(text)) problems.push(`testid "${p}-"`);
  }
  return problems;
}

test('neither HOUSE-STACK.md nor UI-CONTRACT.md is target-specific, by the exact rule', () => {
  assert.deepEqual(wiredTargets(), ['blog', 'books', 'contacts', 'inventory', 'todo'], 'the wired targets');
  assert.deepEqual(targetSpecificProblems(houseStack()), [], 'HOUSE-STACK.md should name no target, route or testid of one');
  assert.deepEqual(targetSpecificProblems(uiContract()), [], 'UI-CONTRACT.md should name no target, route or testid of one');
});

test('a target name, a route or a testid built from a resource path in either document fails the unit tests', LONG, async () => {
  houseStack();
  uiContract();
  await assertCopyPasses();
  await assertChangeFails('trial/phase4/HOUSE-STACK.md', (t) => `${t}\nFor example, the Inventory app.\n`, 'the target name "Inventory" added');
  await assertChangeFails('trial/phase4/UI-CONTRACT.md', (t) => `${t}\nFor example /ui/posts/new.\n`, 'the route "/posts" added');
  await assertChangeFails('trial/phase4/UI-CONTRACT.md', (t) => `${t}\nFor example \`todos-new\`.\n`, 'the testid "todos-new" added');
});
