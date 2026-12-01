// Story 3: Generate a house-stack backend with one command
// Needs network: the CLI runs `npm install` in every generated app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  CLI, FIXTURES, KITCHEN_SPEC, LONG, REPO, generate, generatedApp, listFiles, migrations, readJson, run, runCli, tempDir,
} from './helpers.mjs';

const require = createRequire(import.meta.url);
const out = (r) => r.stdout + r.stderr;

// - [ ] Run with fewer than two arguments, it prints `usage: build <spec.json> <outDir>` and exits 1.
test('run with fewer than two arguments prints usage and exits 1', async () => {
  assert.ok(existsSync(CLI), 'dist/backend/build.js should exist after npm run build');
  for (const args of [[], [KITCHEN_SPEC]]) {
    const r = await runCli(args);
    assert.equal(r.status, 1, `with ${args.length} argument(s) the CLI should exit 1; got ${r.status}\n${out(r)}`);
    assert.ok(out(r).includes('usage: build <spec.json> <outDir>'), `the CLI should print the usage line; got:\n${out(r)}`);
  }
});

// - [ ] A file that is not JSON prints `- The spec is not valid JSON: ...` and exits 2; a spec that fails
//       `validateApiSpec` prints each message as `- <message>` and exits 2. Nothing is written in either case.
test('a file that is not JSON prints "- The spec is not valid JSON: ..." and exits 2, writing nothing', async () => {
  const dir = join(tempDir(), 'app');
  const r = await runCli([join(FIXTURES, 'not-json.spec.json'), dir]);
  assert.equal(r.status, 2, `the CLI should exit 2; got ${r.status}\n${out(r)}`);
  assert.match(r.stdout, /^- The spec is not valid JSON: .+/m);
  assert.ok(!existsSync(dir) || listFiles(dir).length === 0, 'nothing should be written for a spec that is not JSON');
});

test('a spec that fails validateApiSpec prints each message as "- <message>" and exits 2, writing nothing', async () => {
  const { validateApiSpec } = require(join(REPO, 'dist', 'http', 'spec.js'));
  const specPath = join(FIXTURES, 'invalid.spec.json');
  const messages = validateApiSpec(readJson(specPath));
  assert.ok(messages.length >= 2, 'fixture sanity: the invalid spec has several messages');
  const dir = join(tempDir(), 'app');
  const r = await runCli([specPath, dir]);
  assert.equal(r.status, 2, `the CLI should exit 2; got ${r.status}\n${out(r)}`);
  const lines = r.stdout.split('\n');
  for (const m of messages) assert.ok(lines.includes(`- ${m}`), `stdout should hold the line "- ${m}"; got:\n${r.stdout}`);
  assert.ok(!existsSync(dir) || listFiles(dir).length === 0, 'nothing should be written for an invalid spec');
});

// - [ ] A valid spec writes, per resource `<name>` (the resource name in kebab case, e.g. `author`):
//       `src/shared/<name>.ts`, `src/db/<name>-schema.ts` and `src/server/<name>-router.ts`; plus
//       `package.json`, `tsconfig.json`, `drizzle.config.ts`, the shared runtime files and `test/app.test.ts`.
test('a valid spec writes the per-resource files (kebab case) and the app files', LONG, async () => {
  const { dir } = await generatedApp(KITCHEN_SPEC);
  const expected = ['package.json', 'tsconfig.json', 'drizzle.config.ts', 'test/app.test.ts',
    'src/db/client.ts', 'src/server/main.ts', 'src/server/app.ts'];
  for (const n of ['team', 'player', 'head-coach', 'note', 'tag']) {
    expected.push(`src/shared/${n}.ts`, `src/db/${n}-schema.ts`, `src/server/${n}-router.ts`);
  }
  for (const f of expected) assert.ok(existsSync(join(dir, f)), `the generated app should hold ${f}`);
});

// - [ ] It then runs `npm install`, writes the migration SQL into `drizzle/` with drizzle-kit, runs strict
//       `tsc` over the app and runs the generated tests. If any step fails it prints `GATE FAILED (<step>):`
//       and the step's output, and exits 3.
test('it installs the app, writes migration SQL into drizzle/, and the app passes strict tsc and its tests', LONG, async () => {
  const { dir } = await generatedApp(KITCHEN_SPEC);
  assert.ok(existsSync(join(dir, 'node_modules', 'express')), 'npm install should have installed express in the app');
  assert.ok(migrations(dir).files.length >= 1, 'drizzle/ should hold the migration SQL');
  const tsconfig = readJson(join(dir, 'tsconfig.json'));
  assert.equal(tsconfig.compilerOptions?.strict, true, 'the app tsconfig should be strict');
  const tc = await run('npm', ['run', 'typecheck'], { cwd: dir });
  assert.equal(tc.status, 0, `npm run typecheck should pass in the app:\n${out(tc)}`);
  const t = await run('npm', ['test'], { cwd: dir });
  assert.equal(t.status, 0, `npm test should pass in the app:\n${out(t)}`);
});

test('a failing npm install prints "GATE FAILED (npm install):" and exits 3', LONG, async () => {
  const dir = join(tempDir(), 'app');
  const env = {
    ...process.env,
    npm_config_registry: 'http://127.0.0.1:9/',
    npm_config_cache: tempDir('bg-empty-cache-'),
    npm_config_fetch_retries: '0',
    npm_config_fetch_timeout: '3000',
  };
  const r = await runCli([KITCHEN_SPEC, dir], { env });
  assert.equal(r.status, 3, `the CLI should exit 3 when npm install fails; got ${r.status}\n${out(r)}`);
  assert.ok(r.stderr.includes('GATE FAILED (npm install):'), `stderr should say GATE FAILED (npm install):; got:\n${r.stderr}`);
});

// - [ ] On success it prints `ok: <N> resources, strict tsc clean, generated tests passed -> <outDir>` and
//       exits 0.
test('on success it prints "ok: <N> resources, strict tsc clean, generated tests passed -> <outDir>" and exits 0', LONG, async () => {
  const g = await generatedApp(KITCHEN_SPEC);
  assert.equal(g.status, 0);
  assert.ok(g.stdout.split('\n').includes(`ok: 5 resources, strict tsc clean, generated tests passed -> ${g.dir}`),
    `stdout should hold the ok line for 5 resources and ${g.dir}; got:\n${g.stdout}`);
});

// - [ ] Rendering is deterministic: the CLI renders twice and fails if the two results differ.
test('rendering is deterministic: renderBackend gives the same files twice, the files the CLI writes', LONG, async () => {
  const renderPath = join(REPO, 'dist', 'backend', 'render.js');
  assert.ok(existsSync(renderPath), 'dist/backend/render.js (renderBackend) should exist after npm run build');
  const { renderBackend } = require(renderPath);
  const { buildApiModel } = require(join(REPO, 'dist', 'http', 'generate.js'));
  const spec = readJson(KITCHEN_SPEC);
  const a = renderBackend(buildApiModel(spec));
  const b = renderBackend(buildApiModel(spec));
  assert.ok(a instanceof Map, 'renderBackend should return a Map');
  assert.deepEqual([...a], [...b], 'renderBackend should render the same files twice');
  assert.ok(![...a.keys()].some((k) => k.startsWith('drizzle/') || k.startsWith('node_modules/')), 'renderBackend should not render drizzle/ or node_modules/');

  const { dir } = await generatedApp(KITCHEN_SPEC);
  const written = listFiles(dir, ['drizzle', 'node_modules', 'package-lock.json', '.codegen-manifest.json']);
  assert.deepEqual(written, [...a.keys()].sort(), 'the CLI should write exactly the rendered files (besides drizzle/, node_modules/, package-lock.json)');
  for (const [path, text] of a) assert.equal(readFileSync(join(dir, path), 'utf8'), text, `${path} should be written as rendered`);
});

test('two generations of the same spec write identical files', LONG, async () => {
  const first = await generatedApp(KITCHEN_SPEC);
  const second = await generate(KITCHEN_SPEC);
  const skip = ['drizzle', 'node_modules', 'package-lock.json'];
  const files = listFiles(first.dir, skip);
  assert.deepEqual(listFiles(second.dir, skip), files);
  for (const f of files) {
    assert.equal(readFileSync(join(second.dir, f), 'utf8'), readFileSync(join(first.dir, f), 'utf8'), `${f} should be the same in both generations`);
  }
});
