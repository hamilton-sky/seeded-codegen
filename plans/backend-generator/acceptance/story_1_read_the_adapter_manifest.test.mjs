// Story 1: Read the adapter manifest
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO } from './helpers.mjs';

const MANIFEST = join(REPO, 'docs', 'adapter-manifest.md');

function manifest() {
  assert.ok(existsSync(MANIFEST), 'docs/adapter-manifest.md should exist');
  return readFileSync(MANIFEST, 'utf8');
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const tableLines = (text) => text.split('\n').filter((l) => l.trim().startsWith('|') && !/^[\s|:-]+$/.test(l));
/** The concept cell (first column) of every table row. */
const conceptCells = (text) => tableLines(text).map((l) => cells(l)[0] ?? '');

// - [ ] `docs/adapter-manifest.md` exists and has one table row per spec concept: resource, path, each field
//       type (`string`, `number`, `integer`, `boolean`), `optional`, `default`, `unique`, `min`/`max`,
//       `format: "email"`, `immutable`, ref (`field`, `onDelete: restrict`, `onDelete: cascade`,
//       `nestedList`), each operation (`create`, `list`, `get`, `replace`, `update`, `delete`), `filters`,
//       `sort` (with `caseInsensitive`), `paginate` and counters (with `floor`/`ceiling`).
test('docs/adapter-manifest.md exists and has one table row per spec concept', () => {
  const concepts = conceptCells(manifest()).map((c) => c.toLowerCase());
  const needed = [
    'resource', 'path', 'string', 'number', 'integer', 'boolean', 'optional', 'default', 'unique', 'min', 'max',
    'email', 'immutable', 'field', 'restrict', 'cascade', 'nestedlist', 'create', 'list', 'get', 'replace', 'update',
    'delete', 'filters', 'sort', 'caseinsensitive', 'paginate', 'counter', 'floor', 'ceiling',
  ];
  const missing = needed.filter((n) => !concepts.some((c) => c.includes(n)));
  assert.deepEqual(missing, [], `the manifest table should have a row (first column) for each of: ${missing.join(', ')}`);
});

// - [ ] The table has the columns `zod`, `drizzle`, `Express` and `panel-frame-ui (Phase 2)`.
test('the table has the columns zod, drizzle, Express and panel-frame-ui (Phase 2)', () => {
  const headers = tableLines(manifest()).map(cells);
  const want = ['zod', 'drizzle', 'Express', 'panel-frame-ui (Phase 2)'];
  const header = headers.find((h) => want.every((w) => h.some((c) => c.replace(/`/g, '') === w)));
  assert.ok(header, `a table header should have the columns ${want.join(', ')}; headers found: ${JSON.stringify(headers.slice(0, 3))}`);
});

// - [ ] It names the pinned library versions and the error mapping (which Postgres error code becomes which
//       HTTP status).
test('it names the pinned library versions', () => {
  const text = manifest();
  const pins = { express: '5.3.0', zod: '4.6.7', 'drizzle-orm': '0.45.4', '@electric-sql/pglite': '0.6.1', 'drizzle-kit': '0.31.11' };
  for (const [name, version] of Object.entries(pins)) {
    assert.ok(text.includes(name), `the manifest should name ${name}`);
    assert.ok(text.includes(version), `the manifest should name ${name}'s pinned version ${version}`);
  }
});

test('it names the error mapping from Postgres error code to HTTP status', () => {
  const lines = manifest().split('\n');
  const mapping = { 23505: 409, 23001: 409, 23503: 400, 23514: 400 };
  for (const [code, status] of Object.entries(mapping)) {
    assert.ok(lines.some((l) => l.includes(code) && l.includes(String(status))), `a line of the manifest should map Postgres ${code} to HTTP ${status}`);
  }
});

// - [ ] `README.md` and `docs/WHAT-WE-ARE-BUILDING.md` link to it (README links are added with the CLI docs).
test('README.md and docs/WHAT-WE-ARE-BUILDING.md link to it', () => {
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8');
  const what = readFileSync(join(REPO, 'docs', 'WHAT-WE-ARE-BUILDING.md'), 'utf8');
  assert.match(readme, /\]\(\.?\/?docs\/adapter-manifest\.md(#[^)]*)?\)/, 'README.md should link to docs/adapter-manifest.md');
  assert.match(what, /\]\((\.\/)?adapter-manifest\.md(#[^)]*)?\)/, 'docs/WHAT-WE-ARE-BUILDING.md should link to adapter-manifest.md');
});
