// Story 5: The UI renders from the model and UI options; the backend hosts it
// Calls renderUi and renderWeb (dist/web/render.js, or dist/backend/typescript-web.js under ticket 07's B),
// uiPackages (dist/web/packages.js), the targets' webHost and render (dist/backend/targets.js) and the pipeline's
// validate, and reads src/web/'s sources for its imports. "Today" is main at the branch point (helpers.mjs baseline).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  REPO, assertSameFiles, baselineDist, dist, distOptional, importsInto, plainSpec, readSpec, sourceFiles, specFile,
  standInTarget, tempDir,
} from './helpers.mjs';

const SPECS = ['targets/orders/spec.json', 'targets/projects/spec.json', 'targets/booking/spec.json', 'src/fixtures/checks.spec.json', 'examples/http/blog.spec.json'];
const model = (spec) => dist('http/generate.js').buildApiModel(spec);
const baseModel = (spec) => baselineDist('http/generate.js').buildApiModel(spec);
const kebab = (name) => name.replace(/(?!^)([A-Z])/g, '-$1').toLowerCase();

/** renderWeb wherever ticket 07's Answer put it: dist/web/render.js (A) or dist/backend/typescript-web.js (B). */
function renderWebNow() {
  const fn = dist('web/render.js').renderWeb ?? distOptional('backend/typescript-web.js')?.renderWeb;
  assert.equal(typeof fn, 'function', 'renderWeb should be exported by dist/web/render.js or dist/backend/typescript-web.js');
  return fn;
}

// - [ ] `renderUi(model, name, checks?, ui?)` (`dist/web/render.js`) returns the UI's own files: pages, routes, app
//       shell, web runtime, kit, theme, `ui-pages.json`, the component test, the stepper site, `tsconfig.web.json`
//       and `vite.config.ts`. It returns no `package.json`, `tsconfig.json`, `src/server/app.ts` or
//       `test/app.test.ts`.
test('renderUi returns the UI\'s own files, as today\'s --ui app has them, and none of the backend\'s', () => {
  const { renderUi } = dist('web/render.js');
  assert.equal(typeof renderUi, 'function', 'dist/web/render.js should export renderUi');
  for (const rel of SPECS) {
    const spec = readSpec(rel);
    const files = renderUi(model(spec), 'shop', spec.checks, spec.ui);
    for (const p of ['package.json', 'tsconfig.json', 'src/server/app.ts', 'test/app.test.ts']) assert.ok(!files.has(p), `${rel}: renderUi should not return ${p}`);
    const want = ['tsconfig.web.json', 'vite.config.ts', 'ui-pages.json', 'src/web/index.html', 'src/web/main.tsx', 'src/web/routes.tsx',
      'test/ui-components.test.ts', 'src/web/ui/theme.ts', 'src/web/ui/theme.css', ...spec.resources.map((r) => `src/web/${kebab(r.name)}.tsx`)];
    for (const p of want) assert.ok(files.has(p), `${rel}: renderUi should return ${p}`);
    const paths = [...files.keys()];
    assert.ok(paths.some((p) => p.startsWith('stepper-site/')), `${rel}: the stepper site`);
    assert.ok(paths.some((p) => p.startsWith('src/web/runtime/')), `${rel}: the web runtime`);
    assert.ok(paths.filter((p) => p.startsWith('src/web/ui/') && !p.startsWith('src/web/ui/theme.')).length > 0, `${rel}: the kit`);
    // Each is the file today's --ui app has.
    const today = baselineDist('web/render.js').renderWeb(baseModel(spec), 'shop', spec.checks, spec.ui);
    for (const [p, text] of files) {
      assert.ok(today.has(p), `${rel}: ${p} is not a file today's --ui app has`);
      assert.equal(text, today.get(p), `${rel}: ${p} should be today's`);
    }
  }
});

// - [ ] Both registered targets provide a `webHost`; the TypeScript and Python `--ui` apps are composed from
//       `renderUi`'s files and their target's host, and are byte-identical to today's (Story 1).
test('both targets provide a webHost; each target\'s --ui app is renderUi\'s files composed by its host, byte-identical to today\'s', () => {
  const { renderUi } = dist('web/render.js');
  const { uiPackages } = dist('web/packages.js');
  const { TYPESCRIPT_TARGET, PYTHON_TARGET, TARGETS } = dist('backend/targets.js');
  const { renderBackend } = dist('backend/render.js');
  for (const t of TARGETS) assert.equal(typeof t.webHost?.compose, 'function', `${t.id} should provide a webHost with compose`);
  const before = {
    renderBackend: baselineDist('backend/render.js').renderBackend,
    renderWeb: baselineDist('web/render.js').renderWeb,
    renderPythonBackend: baselineDist('backend/python/render.js').renderPythonBackend,
  };
  for (const rel of SPECS) {
    const spec = readSpec(rel);
    const m = model(spec);
    const ui = renderUi(m, 'shop', spec.checks, spec.ui);
    const options = { ui: 'shop', checks: spec.checks, uiOptions: spec.ui };
    // TypeScript: today's renderBackend with renderWeb over it.
    const tsToday = before.renderBackend(baseModel(spec));
    for (const [p, text] of before.renderWeb(baseModel(spec), 'shop', spec.checks, spec.ui)) tsToday.set(p, text);
    assertSameFiles(TYPESCRIPT_TARGET.render(m, options), tsToday, `${rel}: the TypeScript --ui app`);
    const composed = new Map([...renderBackend(m), ...ui, ...TYPESCRIPT_TARGET.webHost.compose(m, { name: 'shop', files: ui, packages: uiPackages(spec.ui) })]);
    assertSameFiles(composed, tsToday, `${rel}: renderBackend, renderUi and the TypeScript host's files`);
    // Python: today's renderPythonBackend with --ui; every file the host composes is in it.
    const pyToday = before.renderPythonBackend(baseModel(spec), options);
    const pyApp = PYTHON_TARGET.render(m, options);
    assertSameFiles(pyApp, pyToday, `${rel}: the Python --ui app`);
    const host = PYTHON_TARGET.webHost.compose(m, { name: 'shop', files: ui, packages: uiPackages(spec.ui) });
    for (const [p, text] of host) assert.equal(pyApp.get(p), text, `${rel}: the Python host's ${p} should be in the Python --ui app`);
  }
});

// - [ ] `renderWeb(model, name, checks?, ui?)` keeps returning exactly today's files (the golden test proves it):
//       `renderUi`'s files composed with the TypeScript host. Where it is exported depends on ticket 07's Answer (the
//       user's): under A from `dist/web/render.js`, as today; under B from `dist/backend/typescript-web.js`.
test('renderWeb returns exactly today\'s files: renderUi\'s files composed with the TypeScript host', () => {
  const { renderUi } = dist('web/render.js');
  const { uiPackages } = dist('web/packages.js');
  const { TYPESCRIPT_TARGET } = dist('backend/targets.js');
  const renderWeb = renderWebNow();
  for (const rel of SPECS) {
    const spec = readSpec(rel);
    for (const [checks, ui] of [[spec.checks, spec.ui], [undefined, undefined], [[], { kit: 'mui', theme: 'ocean', motion: 'none' }]]) {
      const now = renderWeb(model(spec), 'shop', checks, ui);
      assertSameFiles(now, baselineDist('web/render.js').renderWeb(baseModel(spec), 'shop', checks, ui), `${rel}: renderWeb`);
      const files = renderUi(model(spec), 'shop', checks, ui);
      const composed = new Map([...files, ...TYPESCRIPT_TARGET.webHost.compose(model(spec), { name: 'shop', files, packages: uiPackages(ui) })]);
      assertSameFiles(composed, now, `${rel}: renderUi composed with the TypeScript host`);
    }
  }
});

// - [ ] No non-test file under `src/web/` imports from `src/backend/`, with one exception that depends on ticket 07's
//       Answer. Under A, `src/web/render.ts` may import `../backend/typescript-web-host` once. Under B, there is no
//       exception. A unit test enforces whichever was chosen.
test('no non-test file under src/web/ imports from src/backend/, but src/web/render.ts\'s one import of ../backend/typescript-web-host', () => {
  const web = join(REPO, 'src', 'web');
  const backend = join(REPO, 'src', 'backend');
  const found = [];
  for (const f of sourceFiles(web)) for (const s of importsInto(f, backend)) found.push(`${relative(REPO, f)}: ${s}`);
  const allowed = found.filter((x) => x === 'src/web/render.ts: ../backend/typescript-web-host');
  assert.ok(allowed.length <= 1, `render.ts may import ../backend/typescript-web-host once; got ${allowed.length}`);
  assert.deepEqual(found.filter((x) => !allowed.includes(x)), [], 'src/web/ should import nothing else from src/backend/');
});

// - [ ] `WebHost` (`dist/web/host.js`, a type): `{ compose(model, ui: { name, files, packages: UiPackages }):
//       Map<string, string> }`, the files the host adds to or replaces in the backend's; `UiPackages = { dependencies:
//       Record<string, string>; devDependencies: Record<string, string>; scripts: Record<string, string> }`, from
//       `uiPackages(ui?: Partial<UiOptions>)` (`dist/web/packages.js`).
test('uiPackages(ui) gives the UI\'s dependencies, devDependencies and scripts, as today\'s --ui package.json has them for each kit', () => {
  assert.ok(existsSync(join(REPO, 'dist', 'web', 'host.js')), 'dist/web/host.js should exist (WebHost and UiPackages)');
  const { uiPackages } = dist('web/packages.js');
  const { KITS, KIT_IDS } = dist('web/kits.js');
  const spec = readSpec('targets/orders/spec.json');
  for (const ui of [undefined, ...KIT_IDS.map((kit) => ({ kit }))]) {
    const p = uiPackages(ui);
    assert.deepEqual(Object.keys(p).sort(), ['dependencies', 'devDependencies', 'scripts']);
    for (const k of ['dependencies', 'devDependencies', 'scripts']) assert.equal(typeof p[k], 'object', k);
    const today = JSON.parse(baselineDist('web/render.js').renderWeb(baseModel(spec), 'shop', [], ui).get('package.json'));
    for (const k of ['dependencies', 'devDependencies', 'scripts']) {
      for (const [name, value] of Object.entries(p[k])) assert.equal(today[k]?.[name], value, `${ui?.kit ?? 'default'}: ${k}.${name} should be as today's --ui package.json has it`);
    }
    const kit = ui?.kit ?? 'panel-frame-ui';
    for (const [name, value] of Object.entries(KITS[kit].dependencies)) assert.equal(p.dependencies[name], value, `${kit}: its package ${name}`);
    for (const [name, value] of Object.entries(KITS[kit].devDependencies)) assert.equal(p.devDependencies[name], value, `${kit}: its dev package ${name}`);
    assert.ok('react' in p.dependencies, 'React');
    for (const other of KIT_IDS.filter((k) => k !== kit)) {
      for (const name of Object.keys(KITS[other].dependencies)) if (!(name in KITS[kit].dependencies)) assert.ok(!(name in p.dependencies), `${kit} should not carry ${other}'s ${name}`);
    }
    const py = JSON.parse(baselineDist('backend/python/render.js').renderPythonBackend(baseModel(spec), { ui: 'shop', uiOptions: ui }).get('package.json'));
    for (const name of Object.keys(p.dependencies)) assert.ok(name in py.dependencies, `${kit}: today's Python --ui package.json has ${name} too`);
  }
});

// - [ ] `--ui` with a target that has no `webHost` fails `validate` with exit 2 and one `- ` line from
//       `capabilityErrors` naming `ui`, the target's `label` and the first target in `targets` that has a host; a
//       target supports `ui` exactly when it has a `webHost`.
test('--ui with a target that has no webHost fails validate with exit 2 and one line naming ui, its label and typescript; ui is supported exactly when there is a webHost', () => {
  const { parseArgs, validate } = dist('backend/pipeline.js');
  const { capabilityErrors } = dist('backend/target.js');
  const { TARGETS, TYPESCRIPT_TARGET } = dist('backend/targets.js');
  for (const t of TARGETS) assert.equal(t.supports.has('ui'), Boolean(t.webHost), `${t.id}: supports ui exactly when it has a webHost`);
  const standIn = standInTarget();
  assert.equal(standIn.webHost, undefined);
  const targets = [TYPESCRIPT_TARGET, standIn];
  const spec = plainSpec();
  const messages = capabilityErrors(model(spec), standIn, { ui: true }, targets);
  assert.equal(messages.length, 1, JSON.stringify(messages));
  for (const word of [/\bui\b/, standIn.label, 'typescript']) assert.ok(typeof word === 'string' ? messages[0].includes(word) : word.test(messages[0]), `the message should name ${word}; got: ${messages[0]}`);
  assert.deepEqual(capabilityErrors(model(spec), standIn, { ui: false }, targets), [], 'without --ui it renders the spec');
  const args = parseArgs([specFile(spec), join(tempDir(), 'app'), '--ui', 'shop'], targets).value;
  assert.deepEqual(validate(spec, { ...args, target: standIn }, targets), { ok: false, exit: 2, stdout: [`- ${messages[0]}`], stderr: [] });
  assert.equal(validate(spec, { ...args, target: TYPESCRIPT_TARGET }, targets).ok, true);
});
