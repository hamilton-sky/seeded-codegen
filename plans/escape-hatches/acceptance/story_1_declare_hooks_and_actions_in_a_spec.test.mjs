// Story 1: Declare hooks and actions in a spec
// The validation checks run the CLI (`node dist/backend/build.js`) on specs that are invalid only by their
// hooks or actions; the compatibility checks compare this checkout's generator with the start commit's,
// compiled into a temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  EXAMPLES, HOOKS, LONG, REPO, V2_CLI_REL, baseline, baselineDist, dashLines, dist, out, run, runCli, specFile,
  tempDir, ticket01Option,
} from './helpers.mjs';

const item = (extra = {}) => ({
  name: 'Item', path: 'items',
  fields: [{ name: 'name', type: 'string' }, { name: 'quantity', type: 'integer', default: 0 }],
  refs: [], operations: ['create', 'list', 'get', 'update', 'delete'], filters: [],
  counters: [{ action: 'adjust', field: 'quantity', input: 'delta' }],
  ...extra,
});
const spec = (...resources) => ({ resources });

/** Runs the house CLI on `s` into a fresh path; asserts exit 2, `- ` lines only, and nothing written. */
async function refused(s, what) {
  const dir = join(tempDir(), 'app');
  const r = await runCli([specFile(s), dir]);
  assert.equal(r.status, 2, `${what}: node dist/backend/build.js should exit 2; got ${r.status}\n${out(r).slice(-3000)}`);
  assert.ok(dashLines(r).length > 0, `${what}: the CLI should print a "- " line per problem; got:\n${out(r)}`);
  assert.equal(existsSync(dir), false, `${what}: the CLI should write nothing`);
  return dashLines(r);
}
const lineWith = (ls, ...parts) => ls.find((l) => parts.every((p) => (p instanceof RegExp ? p.test(l) : l.includes(p))));

// - [ ] A resource may have `hooks` (an array of hook names) and `actions` (an array of `{ name, label? }`);
//       both are optional and a spec without them is valid exactly as before.
test('hooks and actions are optional: validateHouseSpec accepts every example spec and a spec declaring both', () => {
  const { validateHouseSpec, HOOK_NAMES } = dist('http/spec.js');
  assert.equal(typeof validateHouseSpec, 'function', 'dist/http/spec.js should export validateHouseSpec');
  assert.deepEqual([...HOOK_NAMES], HOOKS, 'HOOK_NAMES should be the five hooks');
  for (const stem of EXAMPLES) {
    const s = JSON.parse(readFileSync(join(REPO, 'examples', 'http', `${stem}.spec.json`), 'utf8'));
    assert.deepEqual(validateHouseSpec(s), [], `${stem}.spec.json (no hooks, no actions) should stay valid`);
  }
  const withBoth = spec(item({ hooks: ['beforeCreate', 'beforeUpdate', 'beforeDelete'], actions: [{ name: 'archive' }, { name: 'mark-done', label: 'Done!' }] }));
  assert.deepEqual(validateHouseSpec(withBoth), [], 'a spec with valid hooks and actions should be valid');
});

// - [ ] `node dist/backend/build.js <spec> <out>` exits 2, prints one `- ` line per problem and writes nothing
//       when: a hook name is not one of the five (the line names it and lists the five); ...
test('build.js exits 2 on an unknown hook name, naming it and listing the five', LONG, async () => {
  const ls = await refused(spec(item({ hooks: ['beforeSave'] })), 'an unknown hook');
  const l = lineWith(ls, 'beforeSave');
  assert.ok(l, `a line should name beforeSave; got:\n${ls.join('\n')}`);
  for (const h of HOOKS) assert.ok(l.includes(h), `the line should list ${h}; got: ${l}`);
});

// ... a hook is listed twice; ...
test('build.js exits 2 on a hook listed twice, naming the resource and the hook', LONG, async () => {
  const ls = await refused(spec(item({ hooks: ['beforeCreate', 'beforeCreate'] })), 'a duplicate hook');
  assert.ok(lineWith(ls, 'Item', 'beforeCreate'), `a line should name Item and beforeCreate; got:\n${ls.join('\n')}`);
});

// ... `beforeUpdate`/`afterUpdate` is declared on a resource with no `update`, no `replace` and no counter, or
// `beforeDelete` on one without `delete` (the line says the hook would never run); ...
test('build.js exits 2 on beforeUpdate/afterUpdate with no update, replace or counter, saying it would never run', LONG, async () => {
  for (const h of ['beforeUpdate', 'afterUpdate']) {
    const ls = await refused(spec(item({ operations: ['create', 'list', 'get', 'delete'], counters: [], hooks: [h] })), `${h} that can never run`);
    assert.ok(lineWith(ls, 'Item', h, /never run/i), `a line should name Item and ${h} and say it would never run; got:\n${ls.join('\n')}`);
  }
});

test('build.js exits 2 on beforeDelete with no delete, saying it would never run', LONG, async () => {
  const ls = await refused(spec(item({ operations: ['create', 'list', 'get', 'update'], hooks: ['beforeDelete'] })), 'beforeDelete that can never run');
  assert.ok(lineWith(ls, 'Item', 'beforeDelete', /never run/i), `a line should name Item and beforeDelete and say it would never run; got:\n${ls.join('\n')}`);
});

test('a counter alone is enough for beforeUpdate and afterUpdate to be valid', () => {
  const { validateHouseSpec } = dist('http/spec.js');
  assert.deepEqual(validateHouseSpec(spec(item({ operations: ['create', 'get'], hooks: ['beforeUpdate', 'afterUpdate'] }))), [],
    'a resource with a counter but no update or replace may declare beforeUpdate and afterUpdate');
});

// ... an action name is not `^[a-z][a-z0-9-]*$`; ...
test('build.js exits 2 on an action name that is not ^[a-z][a-z0-9-]*$', LONG, async () => {
  for (const name of ['Archive', '1st', 'mark_done', '']) {
    const ls = await refused(spec(item({ actions: [{ name }] })), `action name ${JSON.stringify(name)}`);
    assert.ok(name === '' ? ls.length > 0 : lineWith(ls, name), `a line should name the action ${JSON.stringify(name)}; got:\n${ls.join('\n')}`);
  }
});

// ... two actions share a name; ...
test('build.js exits 2 on two actions sharing a name', LONG, async () => {
  const ls = await refused(spec(item({ actions: [{ name: 'archive' }, { name: 'archive', label: 'Again' }] })), 'a duplicate action');
  assert.ok(lineWith(ls, 'archive'), `a line should name archive; got:\n${ls.join('\n')}`);
});

// ... an action name equals a counter's action or a `nestedList` child's path of that resource (the line names
// the route it clashes with); ...
test('build.js exits 2 on an action named like a counter, naming the route it clashes with', LONG, async () => {
  const ls = await refused(spec(item({ actions: [{ name: 'adjust' }] })), 'an action clashing with a counter');
  assert.ok(lineWith(ls, 'adjust', 'items'), `a line should name the clashing route /items/:id/adjust; got:\n${ls.join('\n')}`);
});

test('build.js exits 2 on an action named like a nestedList child\'s path, naming the route it clashes with', LONG, async () => {
  const shelf = { name: 'Shelf', path: 'shelves', fields: [{ name: 'label', type: 'string' }], refs: [], operations: ['create', 'list', 'get'], filters: [], counters: [], actions: [{ name: 'books' }] };
  const book = { name: 'Book', path: 'books', fields: [{ name: 'title', type: 'string' }], refs: [{ resource: 'Shelf', field: 'shelfId', onDelete: 'cascade', nestedList: true }], operations: ['create', 'list'], filters: [], counters: [] };
  const ls = await refused(spec(shelf, book), 'an action clashing with a nestedList');
  assert.ok(lineWith(ls, 'books', 'shelves'), `a line should name the clashing route /shelves/:id/books; got:\n${ls.join('\n')}`);
});

// ... an action's export name (camel case of its name) equals a hook name; ...
test('build.js exits 2 on an action whose export name equals a hook name', LONG, async () => {
  const ls = await refused(spec(item({ actions: [{ name: 'before-create' }] })), 'an action exported as beforeCreate');
  assert.ok(lineWith(ls, 'beforeCreate'), `a line should name the clash with beforeCreate; got:\n${ls.join('\n')}`);
});

// ... `hooks` or `actions` is not an array.
test('build.js exits 2 when hooks or actions is not an array, without crashing', LONG, async () => {
  for (const [key, value] of [['hooks', 'beforeCreate'], ['actions', { name: 'archive' }]]) {
    const ls = await refused(spec(item({ [key]: value })), `${key} not an array`);
    assert.ok(lineWith(ls, key), `a line should name ${key}; got:\n${ls.join('\n')}`);
  }
});

test('build.js prints one "- " line per problem', LONG, async () => {
  const other = { ...item(), name: 'Box', path: 'boxes', hooks: ['afterSave'] };
  const ls = await refused(spec(item({ actions: [{ name: 'adjust' }] }), other), 'two problems');
  assert.equal(ls.length, 2, `two problems should print exactly two "- " lines; got:\n${ls.join('\n')}`);
});

// - [ ] Hooks and actions are checked only on the house-stack path: `validateHouseSpec(spec)` (§ Interfaces) runs
//       `validateApiSpec` and adds the checks above, and only `node dist/backend/build.js` calls it.
//       `validateApiSpec`, `API_SPEC_JSON_SCHEMA` ... and `node dist/http/build.js` ... are unchanged:
//       `sha256(JSON.stringify(API_SPEC_JSON_SCHEMA))` is still `36a1ef3d...`, ...
test('validateHouseSpec runs validateApiSpec and adds the hook/action checks; the schema hash is unchanged', () => {
  const { validateHouseSpec, validateApiSpec, API_SPEC_JSON_SCHEMA } = dist('http/spec.js');
  assert.equal(typeof validateHouseSpec, 'function', 'dist/http/spec.js should export validateHouseSpec');
  assert.equal(createHash('sha256').update(JSON.stringify(API_SPEC_JSON_SCHEMA)).digest('hex'),
    '36a1ef3d4edfe8ddc99db23cd1a334249dbceb40efa55add529752d5aac2e1d6', 'API_SPEC_JSON_SCHEMA should be unchanged');
  const s = spec(item({ operations: ['list'], hooks: ['beforeSave'] }));
  const api = validateApiSpec(s);
  assert.ok(api.length > 0, 'the spec has an API problem (no create)');
  const house = validateHouseSpec(s);
  for (const m of api) assert.ok(house.includes(m), `validateHouseSpec should include validateApiSpec's message: ${m}`);
  assert.ok(house.some((m) => m.includes('beforeSave')), `validateHouseSpec should add the hook check; got ${JSON.stringify(house)}`);
});

// ... `validateApiSpec` returns the same messages as before for any spec (it ignores `hooks` and `actions`, as it
// ignores any key it does not know today), ...
test('validateApiSpec ignores hooks and actions and answers as before, while validateHouseSpec reads them', LONG, () => {
  const before = baselineDist('http/spec.js').validateApiSpec;
  const { validateApiSpec, validateHouseSpec } = dist('http/spec.js');
  const specs = [
    spec(item({ hooks: ['beforeSave', 'beforeSave'], actions: [{ name: 'Bad Name' }, { name: 'adjust' }] })),
    spec(item({ operations: ['list'], hooks: 'nope', actions: 7 })),
    spec(item({ hooks: ['beforeCreate'], actions: [{ name: 'archive' }] })),
  ];
  for (const s of specs) assert.deepEqual(validateApiSpec(s), before(s), `validateApiSpec should answer as before for ${JSON.stringify(s)}`);
  assert.ok(validateHouseSpec(specs[0]).some((m) => m.includes('beforeSave')), 'validateHouseSpec should reject the unknown hook validateApiSpec ignores');
});

// ... and the v2 CLI's output and exit code for a given spec are what they were.
test('the v2 CLI answers a spec with hooks and actions exactly as before; only build.js reads them', LONG, async () => {
  const base = baseline();
  const cases = [
    spec(item({ hooks: ['beforeSave'], actions: [{ name: 'adjust' }] })),
    spec(item({ operations: ['list'], hooks: ['beforeSave'] })),
  ];
  for (const s of cases) {
    const file = specFile(s);
    const now = await run(process.execPath, [join(REPO, V2_CLI_REL), file, join(tempDir(), 'v2')]);
    const then = await run(process.execPath, [join(base, V2_CLI_REL), file, join(tempDir(), 'v2')]);
    const norm = (r) => out(r).replace(/-> \S+/g, '-> <out>');
    assert.equal(now.status, then.status, `the v2 CLI's exit code should be what it was for ${JSON.stringify(s)}`);
    assert.equal(norm(now), norm(then), `the v2 CLI's output should be what it was for ${JSON.stringify(s)}`);
  }
  await refused(cases[0], 'the same spec given to the house-stack CLI');
});

// - [ ] For each of the five `examples/http/*.spec.json` ..., every file `renderBackend(buildApiModel(spec))`
//       returns is byte-identical to what it returned before this feature, with the same set of paths. Every file
//       `renderWeb(buildApiModel(spec), <stem>)` returns ... is byte-identical too, with the same set of paths,
//       with one exception that depends on ticket 01's Answer: Option A ... four ... may differ; Option B: no file
//       differs. (The `.codegen-manifest.json` that `build.js` adds is not returned by either function.)
test('the five example specs declare nothing custom, get no stubs, and render as before (ticket 01\'s option)', LONG, () => {
  const option = ticket01Option();
  const { renderCustomStubs } = dist('backend/render-custom.js');
  const now = { gen: dist('http/generate.js'), backend: dist('backend/render.js'), web: dist('web/render.js') };
  const then = { gen: baselineDist('http/generate.js'), backend: baselineDist('backend/render.js'), web: baselineDist('web/render.js') };
  for (const stem of EXAMPLES) {
    const s = JSON.parse(readFileSync(join(REPO, 'examples', 'http', `${stem}.spec.json`), 'utf8'));
    assert.equal(renderCustomStubs(now.gen.buildApiModel(s)).size, 0, `${stem}: renderCustomStubs should return no stub`);
    const compare = (kind, a, b, allowed) => {
      assert.deepEqual([...a.keys()].sort(), [...b.keys()].sort(), `${stem}: ${kind} should return the same set of paths as before`);
      assert.ok(!a.has('.codegen-manifest.json'), `${stem}: ${kind} should not return the manifest`);
      for (const [p, text] of b) {
        if (allowed.includes(p)) continue;
        assert.equal(a.get(p), text, `${stem}: ${kind}'s ${p} should be byte-identical to before`);
      }
    };
    compare('renderBackend', now.backend.renderBackend(now.gen.buildApiModel(s)), then.backend.renderBackend(then.gen.buildApiModel(s)), []);
    const allowed = option === 'B' ? [] : [
      'src/web/runtime/config.ts',
      'src/web/runtime/detail-page.tsx',
      `stepper-site/poms/${stem}/pages/base_page.py`,
      `stepper-site/stepper/sites/${stem}/pages/resource_actions.py`,
    ];
    compare(`renderWeb (option ${option})`, now.web.renderWeb(now.gen.buildApiModel(s), stem), then.web.renderWeb(then.gen.buildApiModel(s), stem), allowed);
  }
});
