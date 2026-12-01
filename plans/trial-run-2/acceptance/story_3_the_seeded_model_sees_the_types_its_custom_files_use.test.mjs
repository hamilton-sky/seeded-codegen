// Story 3: The seeded model sees the types its custom files use.
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILD_JS, MIN, REPO, RUN_SEEDED, cliJson, existsSync, fakeClaude, join, mkdirSync, node, phase4Env, readFileSync,
  readJson, tail, tempDir, writeFileSync,
} from './helpers.mjs';

// The generated app a fake generator lays out: each file carries a marker, so the prompt shows it was read at run time.
const APP_FILES = {
  'src/server/hooks.ts': '// TR2-HOOKS-MARK hooks.ts as generated\nexport type HookContext = { db: unknown };\nexport type Change<Input> = { kind: "create"; input: Input };\nexport function actionRoute(): void {}\n',
  'src/server/http.ts': '// TR2-HTTP-REST the rest of http.ts\nexport class HttpError extends Error {\n  constructor(public status: number, message: string) { super(message); }\n}\n',
  'src/db/todo-schema.ts': '// TR2-TODO-SCHEMA-MARK\nexport const todos = "todos table";\n',
  'src/db/tag-schema.ts': '// TR2-TAG-SCHEMA-MARK\nexport const tags = "tags table";\n',
  'src/shared/todo.ts': '// TR2-SHARED-TODO-MARK\nexport type TodoInput = { title: string };\n',
};
const STUB_PATH = 'src/server/todo.custom.ts';
const STUB = [
  'import type { Todo } from "../db/todo-schema.ts";',
  'import type { TodoInput } from "../shared/todo.ts";',
  'import { HttpError } from "./http.ts";',
  'import type { HookContext } from "./hooks.ts";',
  '// TR2-STUB-MARK: Throw new HttpError(status, message) to refuse the request.',
  'export async function beforeCreate(input: TodoInput, ctx: HookContext): Promise<void> {}',
  '',
].join('\n');

/**
 * A fake generator (PHASE4_BUILD): its first call writes APP_FILES and the stub into the app and prints
 * `wrote stub: <path>` (after `junkMb` MB of other output, when given); every later call exits 0.
 */
function fakeBuild({ junkMb = 0 } = {}) {
  const dir = tempDir('tr2-build-');
  const file = join(dir, 'build.js');
  const log = join(dir, 'calls.log');
  writeFileSync(file, `'use strict';
const fs = require('node:fs');
const path = require('node:path');
const [, , spec, app] = process.argv;
let n = 0;
try { n = fs.readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter(Boolean).length; } catch {}
fs.appendFileSync(${JSON.stringify(log)}, 'call\\n');
if (n > 0) process.exit(0);
const files = ${JSON.stringify({ ...APP_FILES, [STUB_PATH]: STUB })};
for (const [rel, text] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(app, rel)), { recursive: true });
  fs.writeFileSync(path.join(app, rel), text);
}
const junk = 'x'.repeat(1024 * 1024 - 1) + '\\n';
let left = ${Number(junkMb)};
const next = () => {
  while (left > 0) { left--; if (!process.stdout.write(junk)) { process.stdout.once('drain', next); return; } }
  process.stdout.write('wrote stub: ${STUB_PATH}\\n');
  process.exitCode = 0;
};
next();
`);
  return file;
}

const todoSpecWithHook = () => {
  const spec = readJson(join(REPO, 'examples', 'http', 'todos.spec.json'));
  spec.resources[0].hooks = ['beforeCreate'];
  return spec;
};

/** run-seeded.mjs todo haiku with a fake claude (the spec, then the custom file) and the fake generator. */
async function seededRun({ junkMb = 0 } = {}) {
  const claude = fakeClaude([
    { json: cliJson({ structured: todoSpecWithHook() }) },
    { json: cliJson({ structured: { files: [{ path: STUB_PATH, content: '// written by the model\n' }] } }) },
  ]);
  const p = phase4Env(claude, { PHASE4_BUILD: fakeBuild({ junkMb }) });
  const r = await node(RUN_SEEDED, ['todo', 'haiku'], { env: p.env, timeoutMs: 15 * MIN });
  const runJson = join(p.runs, 'seeded', 'todo', 'haiku', 'run.json');
  return { r, calls: claude.calls(), run: existsSync(runJson) ? readJson(runJson) : null };
}

// - [ ] The custom-file prompt (`trial/phase4/run-seeded.mjs`) shows, after the stubs:
//       - the generated `src/server/hooks.ts` (`HookContext`, `Change`, `actionRoute`);
//       - the `HttpError` export line of `src/server/http.ts`;
//       - every module the stubs import (`../db/<x>-schema.ts`, `../shared/<x>.ts`);
//       - every resource's `src/db/<x>-schema.ts`.
//
//       Each is read from the generated app at run time.
describe('the custom-file prompt', () => {
  let res;
  before(async () => { res = await seededRun(); });
  const customPrompt = () => {
    assert.equal(res.r.status, 0, `run-seeded should write its run.json:\n${tail(res.r)}`);
    const call = res.calls.find((c) => typeof c.prompt === 'string' && c.prompt.includes('TR2-STUB-MARK'));
    assert.ok(call, `no model call was shown the stub; calls made: ${res.calls.length}`);
    return call.prompt;
  };
  const after = (prompt, what, text) => {
    const stubAt = prompt.indexOf('TR2-STUB-MARK');
    const at = prompt.indexOf(text.trim());
    assert.ok(at >= 0, `the custom-file prompt should show ${what}`);
    assert.ok(at > stubAt, `${what} should come after the stubs`);
  };

  test('shows the generated src/server/hooks.ts after the stubs', () => {
    after(customPrompt(), 'src/server/hooks.ts', APP_FILES['src/server/hooks.ts']);
  });

  test('shows the HttpError export line of src/server/http.ts', () => {
    after(customPrompt(), 'the HttpError export line', 'export class HttpError extends Error {');
  });

  test('shows every module the stubs import', () => {
    const p = customPrompt();
    after(p, '../db/todo-schema.ts', APP_FILES['src/db/todo-schema.ts']);
    after(p, '../shared/todo.ts', APP_FILES['src/shared/todo.ts']);
  });

  test('shows every resource\'s src/db/<x>-schema.ts, imported or not', () => {
    after(customPrompt(), 'src/db/tag-schema.ts', APP_FILES['src/db/tag-schema.ts']);
  });

  // - [ ] `httpErrorHint` is gone from `run-seeded.mjs`, and so is the extra prompt line it added.
  test('httpErrorHint and the prompt line it added are gone', () => {
    assert.doesNotMatch(readFileSync(RUN_SEEDED, 'utf8'), /httpErrorHint/, 'run-seeded.mjs should no longer have httpErrorHint');
    assert.ok(!customPrompt().includes('which the stub\'s comments mention, is exported by the generated'), 'the custom-file prompt should not carry httpErrorHint\'s line');
  });
});

// - [ ] A stub that says `throw new HttpError` imports it: every stub with `beforeCreate`, `beforeUpdate`,
//       `beforeDelete` or an action has `import { HttpError } from "./http.ts";`. Only a stub whose hooks are all
//       `after*` hooks leaves the import out.
test('every stub with a before* hook or an action imports HttpError; an after*-only stub does not', { timeout: 15 * MIN }, async () => {
  const resource = (name, path, extra) => ({
    name, path, fields: [{ name: 'title', type: 'string' }], refs: [], operations: ['create', 'list', 'get', 'update', 'delete'],
    filters: [], counters: [], ...extra,
  });
  const spec = { resources: [
    resource('Alpha', 'alphas', { hooks: ['beforeCreate'] }),
    resource('Bravo', 'bravos', { hooks: ['beforeUpdate', 'afterUpdate'] }),
    resource('Charlie', 'charlies', { hooks: ['beforeDelete'] }),
    resource('Delta', 'deltas', { actions: [{ name: 'archive' }] }),
    resource('Echo', 'echos', { hooks: ['afterCreate', 'afterUpdate'] }),
  ] };
  const dir = tempDir('tr2-stubs-');
  const specPath = join(dir, 'spec.json');
  writeFileSync(specPath, JSON.stringify(spec));
  const app = join(dir, 'app');
  // No npm on PATH: the generator writes the app and its stubs, then its gate stops at npm install.
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  const r = await node(BUILD_JS, [specPath, app], { env: { PATH: bin }, timeoutMs: 10 * MIN });
  const stubs = Object.fromEntries([...r.stdout.matchAll(/^wrote stub: (.+)$/gm)].map((m) => [m[1].trim(), readFileSync(join(app, m[1].trim()), 'utf8')]));
  const IMPORT = 'import { HttpError } from "./http.ts";';
  const of = (kebab) => {
    const key = Object.keys(stubs).find((k) => k.endsWith(`/${kebab}.custom.ts`));
    assert.ok(key, `the generator should write a stub for ${kebab}:\n${tail(r)}`);
    return stubs[key];
  };
  for (const k of ['alpha', 'bravo', 'charlie', 'delta']) assert.ok(of(k).includes(IMPORT), `${k}.custom.ts should import HttpError`);
  assert.ok(!of('echo').includes(IMPORT), 'echo.custom.ts has only after* hooks and should not import HttpError');
});

// - [ ] When the generator's stdout was cut (`stdoutCut`), the run's `reason` gets a note saying that stub paths may be
//       missing.
test('a cut generator stdout puts a note in the run\'s reason that stub paths may be missing', { timeout: 20 * MIN }, async () => {
  const res = await seededRun({ junkMb: 34 });
  assert.equal(res.r.status, 0, tail(res.r));
  assert.ok(res.run, 'run.json should be written');
  assert.match(res.run.reason, /stub/i, `the reason should mention the stub paths: ${JSON.stringify(res.run.reason)}`);
  assert.match(res.run.reason, /missing/i, `the reason should say they may be missing: ${JSON.stringify(res.run.reason)}`);
});

