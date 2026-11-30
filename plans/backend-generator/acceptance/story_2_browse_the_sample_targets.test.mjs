// Story 2: Browse the sample targets
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { REPO, readJson } from './helpers.mjs';

const TARGETS = join(REPO, 'targets');
const ALL = ['todo', 'inventory', 'blog', 'booking', 'realworld', 'sky-brain-ids', 'books', 'contacts'];
// The story 6 tests add short-lived targets named `zz-acceptance-*`; they are not part of the folder.
const TEMP = /^zz-acceptance-/;

// - [ ] `targets/README.md` explains what a target is and lists every subfolder.
test('targets/README.md explains what a target is and lists every subfolder', () => {
  const readme = join(TARGETS, 'README.md');
  assert.ok(existsSync(readme), 'targets/README.md should exist');
  const text = readFileSync(readme, 'utf8');
  assert.match(text, /target/i, 'targets/README.md should explain what a target is');
  const subfolders = readdirSync(TARGETS).filter((n) => !TEMP.test(n) && statSync(join(TARGETS, n)).isDirectory());
  for (const name of new Set([...ALL, ...subfolders])) {
    assert.ok(text.includes(name), `targets/README.md should list the subfolder ${name}`);
  }
});

// - [ ] `targets/` has the subfolders `todo`, `inventory`, `blog`, `booking`, `realworld`, `sky-brain-ids`,
//       `books` and `contacts`, and each holds a `requests.md` written in plain words (no spec, no code).
test('targets/ has the eight subfolders, each with a requests.md in plain words', () => {
  for (const name of ALL) {
    const file = join(TARGETS, name, 'requests.md');
    assert.ok(existsSync(file), `targets/${name}/requests.md should exist`);
    const text = readFileSync(file, 'utf8');
    assert.ok(text.trim().length > 0, `targets/${name}/requests.md should not be empty`);
    assert.doesNotMatch(text, /```/, `targets/${name}/requests.md should hold no code blocks`);
    assert.doesNotMatch(text, /"resources"\s*:|"operations"\s*:|"fields"\s*:/, `targets/${name}/requests.md should hold no spec`);
  }
});

// - [ ] The five trial tasks are wired as targets: `todo`, `books`, `contacts`, `inventory` and `blog` each hold
//       a `target.json` of the shape `{"spec": "<repo path>", "acceptance": "<repo path>"}` pointing at the
//       existing `examples/http/<name>.spec.json` and `trial/acceptance/0N-<name>.test.mjs`. Both paths exist.
test('the five trial tasks are wired as targets with target.json', () => {
  const wiring = {
    todo: ['examples/http/todos.spec.json', 'trial/acceptance/01-todos.test.mjs'],
    books: ['examples/http/books.spec.json', 'trial/acceptance/02-books.test.mjs'],
    contacts: ['examples/http/contacts.spec.json', 'trial/acceptance/03-contacts.test.mjs'],
    inventory: ['examples/http/inventory.spec.json', 'trial/acceptance/04-inventory.test.mjs'],
    blog: ['examples/http/blog.spec.json', 'trial/acceptance/05-blog.test.mjs'],
  };
  for (const [name, [spec, acceptance]] of Object.entries(wiring)) {
    const file = join(TARGETS, name, 'target.json');
    assert.ok(existsSync(file), `targets/${name}/target.json should exist`);
    const t = readJson(file);
    assert.deepEqual(Object.keys(t).sort(), ['acceptance', 'spec'], `targets/${name}/target.json should have exactly the keys spec and acceptance`);
    assert.equal(typeof t.spec, 'string');
    assert.equal(typeof t.acceptance, 'string');
    assert.equal(normalize(t.spec), normalize(spec), `targets/${name}/target.json spec should point at ${spec}`);
    assert.equal(normalize(t.acceptance), normalize(acceptance), `targets/${name}/target.json acceptance should point at ${acceptance}`);
    assert.ok(existsSync(join(REPO, t.spec)), `${t.spec} should exist`);
    assert.ok(existsSync(join(REPO, t.acceptance)), `${t.acceptance} should exist`);
  }
});

// - [ ] `booking`, `realworld` and `sky-brain-ids` have no `target.json` (requests only, for later phases).
test('booking, realworld and sky-brain-ids have no target.json', () => {
  for (const name of ['booking', 'realworld', 'sky-brain-ids']) {
    assert.ok(existsSync(join(TARGETS, name, 'requests.md')), `targets/${name}/requests.md should exist`);
    assert.ok(!existsSync(join(TARGETS, name, 'target.json')), `targets/${name} should have no target.json`);
  }
});
