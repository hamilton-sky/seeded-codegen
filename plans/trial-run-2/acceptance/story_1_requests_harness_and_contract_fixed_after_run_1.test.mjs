// Story 1: Requests, harness and contract fixed after run 1.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HARNESS, MIN, REPO, UI_CONTRACT, codeSpans, esc, existsSync, fakeApp, join, mutableCopy, namedInBackticks,
  readFileSync, readJson, refSpecPath, requestsOf, run, tail, targetJson, tempDir, wiredTargets, workflowFiles,
  writeFileSync,
} from './helpers.mjs';

// ── What a target's checks send and read ──────────────────────────────────────────────────────────────

/** Path pieces: the literal segments in resource or action position (even positions), and the query names. */
function pathNames(path) {
  const [p, q = ''] = path.split('?');
  const segments = p.split('/').filter(Boolean)
    .filter((s, i) => i % 2 === 0 && !s.includes('{{') && !s.includes('${'));
  const params = q.split('&').map((kv) => kv.split('=')[0]).filter((k) => k && !k.includes('{{') && !k.includes('${'));
  return { segments, params };
}

/** Every key of a JSON value's objects, at any depth. */
function jsonKeys(v, into = new Set()) {
  if (Array.isArray(v)) for (const x of v) jsonKeys(x, into);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { into.add(k); jsonKeys(x, into); }
  return into;
}

/** name -> the files using it, for each kind: fields, params, segments, statuses. */
function usedNames(t) {
  const used = { fields: new Map(), params: new Map(), segments: new Map(), statuses: new Map() };
  const add = (kind, name, file) => {
    if (!used[kind].has(name)) used[kind].set(name, new Set());
    used[kind].get(name).add(file);
  };
  for (const f of workflowFiles(t)) {
    const file = f.slice(REPO.length + 1);
    for (const s of readJson(f).steps ?? []) {
      const x = s.extra ?? {};
      if (s.action === 'http_request') {
        if (typeof x.path === 'string') {
          const { segments, params } = pathNames(x.path);
          for (const seg of segments) add('segments', seg, file);
          for (const p of params) add('params', p, file);
        }
        for (const k of jsonKeys(x.json)) add('fields', k, file);
      }
      if ((s.action === 'http_assert_json' || s.action === 'http_store') && typeof x.path === 'string') {
        for (const part of x.path.split('.')) if (part && !/^\d+$/.test(part)) add('fields', part, file);
      }
      if (s.action === 'http_assert_status' && x.expected !== undefined) add('statuses', String(x.expected), file);
    }
  }
  const acceptance = join(REPO, targetJson(t).acceptance);
  const file = targetJson(t).acceptance;
  const src = readFileSync(acceptance, 'utf8');
  for (const m of src.matchAll(/call\(\s*'(?:GET|POST|PUT|PATCH|DELETE)'\s*,\s*([`'"])(.*?)\1\s*(?:,\s*\{([^)]*?)\})?\s*\)/g)) {
    const { segments, params } = pathNames(m[2]);
    for (const seg of segments) add('segments', seg, file);
    for (const p of params) add('params', p, file);
    if (m[3]) for (const k of m[3].matchAll(/(?:^|[,{\s])([A-Za-z_]\w*)\s*:/g)) add('fields', k[1], file);
  }
  const notFields = new Set(['some', 'every', 'find', 'filter', 'map', 'length', 'forEach', 'includes', 'at', 'slice', 'sort', 'reduce', 'indexOf', 'findIndex']);
  for (const m of src.matchAll(/\.body\.([A-Za-z_]\w*)/g)) if (!notFields.has(m[1])) add('fields', m[1], file);
  for (const m of src.matchAll(/\.status\s*(?:,|===|!==|==)\s*([1-5]\d\d)\b/g)) add('statuses', m[1], file);
  return used;
}

/** What a target's requests.md does not name: "<kind> <name> (used in <files>)". */
function missingNames(t) {
  const text = requestsOf(t);
  const used = usedNames(t);
  const missing = [];
  for (const kind of ['fields', 'params', 'segments']) {
    for (const [name, files] of used[kind]) if (!namedInBackticks(text, name)) missing.push(`${kind.slice(0, -1)} \`${name}\` (used in ${[...files].join(', ')})`);
  }
  for (const [status, files] of used.statuses) {
    if (!new RegExp(`\\b${status}\\b`).test(text)) missing.push(`status ${status} (asserted in ${[...files].join(', ')})`);
  }
  return missing;
}

// - [ ] Each wired target's `requests.md` names, in backticks, every JSON field that its acceptance file or workflows
//       send or read (`delta` included). It also names every query parameter, every literal path segment (`/adjust`),
//       and every HTTP status they assert (201, 200, 204, 400, 404, 409, as used). It says that a delete answers 204
//       with no body.
test('each wired target\'s requests.md names every field, query parameter, path segment and status its checks use', () => {
  const problems = [];
  for (const t of wiredTargets()) {
    for (const m of missingNames(t)) problems.push(`${t}: requests.md does not name ${m}`);
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('inventory\'s requests.md names `delta` and `/adjust` in backticks', () => {
  const text = requestsOf('inventory');
  assert.ok(namedInBackticks(text, 'delta'), 'targets/inventory/requests.md should name `delta` in backticks');
  assert.ok(codeSpans(text).some((s) => /\/adjust\b/.test(s)), 'targets/inventory/requests.md should name the path segment `/adjust` in backticks');
});

test('each wired target\'s requests.md says that a delete answers 204 with no body', () => {
  const problems = [];
  for (const t of wiredTargets()) {
    const ok = requestsOf(t).split(/\n\s*\n|\n(?=\s*[-*] )/).some((chunk) => /\b204\b/.test(chunk) && /\bno (response )?body\b|\bempty body\b|\bwithout (a |any )?body\b/i.test(chunk));
    if (!ok) problems.push(`${t}: requests.md does not say that a delete answers 204 with no body`);
  }
  assert.deepEqual(problems, [], problems.join('\n'));
});

// - [ ] `node --test dist/phase4-requests.test.js` fails if an acceptance file or workflow of any wired target uses a
//       body field, query parameter, path segment or status that the target's `requests.md` does not name. The test
//       names the target, the file and the missing name.
describe('dist/phase4-requests.test.js', () => {
  test('passes on this checkout', async () => {
    assert.ok(existsSync(join(REPO, 'dist', 'phase4-requests.test.js')), 'dist/phase4-requests.test.js should exist after npm run build');
    const r = await run(process.execPath, ['--test', 'dist/phase4-requests.test.js'], { timeoutMs: 5 * MIN });
    assert.equal(r.status, 0, `node --test dist/phase4-requests.test.js should pass on this checkout:\n${tail(r)}`);
  });

  test('fails naming the target, the file and the field when requests.md stops naming a body field', async () => {
    const copy = mutableCopy();
    assert.ok(existsSync(join(copy, 'dist', 'phase4-requests.test.js')), 'dist/phase4-requests.test.js should exist after npm run build');
    const req = join(copy, 'targets', 'inventory', 'requests.md');
    writeFileSync(req, readFileSync(req, 'utf8').replace(/delta/g, 'change'));
    const r = await run(process.execPath, ['--test', 'dist/phase4-requests.test.js'], { cwd: copy, timeoutMs: 5 * MIN });
    assert.notEqual(r.status, 0, `the requests test should fail when inventory's requests.md never names delta:\n${tail(r)}`);
    const o = `${r.stdout}${r.stderr}`;
    assert.match(o, /inventory/, 'the failure should name the target');
    assert.match(o, /\bdelta\b/, 'the failure should name the missing field');
    assert.match(o, /04-inventory\.test\.mjs|inventory_archive|inventory_stock/, 'the failure should name the file that uses it');
  });

  test('fails naming the target, the file and the segment when requests.md stops naming a path segment', async () => {
    const copy = mutableCopy();
    assert.ok(existsSync(join(copy, 'dist', 'phase4-requests.test.js')), 'dist/phase4-requests.test.js should exist after npm run build');
    const req = join(copy, 'targets', 'inventory', 'requests.md');
    writeFileSync(req, readFileSync(req, 'utf8').replace(/adjust/g, 'change'));
    const r = await run(process.execPath, ['--test', 'dist/phase4-requests.test.js'], { cwd: copy, timeoutMs: 5 * MIN });
    assert.notEqual(r.status, 0, `the requests test should fail when inventory's requests.md never names /adjust:\n${tail(r)}`);
    const o = `${r.stdout}${r.stderr}`;
    assert.match(o, /inventory/, 'the failure should name the target');
    assert.match(o, /adjust/, 'the failure should name the missing segment');
  });
});

// - [ ] `trial/acceptance/harness.mjs` `startApp(dir, readyPath)` counts the app as started once `GET <readyPath>` (the
//       target's first resource list, e.g. `/todos`) answers 2xx. Redirects are not followed. When the app does not
//       start within 60 s, the error says which path was asked and what came back last: the status and `Location` of
//       a redirect, with `redirect loop` when it points back at a path already seen; a status; or the connection error.
describe('startApp(dir, readyPath)', { concurrency: true }, () => {
  const harness = async () => {
    process.env.APP_DIR ??= tempDir('tr2-appdir-');
    return import(HARNESS);
  };
  /** startApp's outcome: { app } when it resolved (stopped at once), { error } when it threw. */
  const outcome = async (dir, ...args) => {
    const { startApp } = await harness();
    try {
      const app = await startApp(dir, ...args);
      return { app };
    } catch (error) {
      return { error };
    }
  };

  test('counts the app as started once GET <readyPath> answers 2xx, whatever / does', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp(`require('node:http').createServer((q, r) => {
  if (q.url === '/contacts') { r.setHeader('content-type', 'application/json'); r.end('[]'); return; }
  r.statusCode = 302; r.setHeader('location', '/'); r.end();
}).listen(Number(process.env.PORT), '127.0.0.1');`);
    const t0 = Date.now();
    const o = await outcome(app, '/contacts');
    o.app?.stop();
    assert.ok(o.app, `startApp(dir, '/contacts') should resolve once /contacts answers 200: ${o.error?.message}`);
    assert.ok(Date.now() - t0 < 30_000, 'it should not wait for / at all');
  });

  test('does not follow a redirect at readyPath, and says where it pointed', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp(`require('node:http').createServer((q, r) => {
  if (q.url === '/todos') { r.statusCode = 302; r.setHeader('location', '/login'); r.end(); return; }
  r.setHeader('content-type', 'application/json'); r.end('[]');
}).listen(Number(process.env.PORT), '127.0.0.1');`);
    const o = await outcome(app, '/todos');
    o.app?.stop();
    assert.ok(o.error, 'a 302 at /todos is not 2xx, so the app should never count as started');
    assert.match(o.error.message, /^app did not start in 60s: GET \/todos: /);
    assert.match(o.error.message, /302/);
    assert.match(o.error.message, /\/login/);
    assert.doesNotMatch(o.error.message, /redirect loop/);
  });

  test('a redirect back at a path already seen is called a redirect loop', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp(`require('node:http').createServer((q, r) => { r.statusCode = 302; r.setHeader('location', '/todos'); r.end(); }).listen(Number(process.env.PORT), '127.0.0.1');`);
    const o = await outcome(app, '/todos');
    o.app?.stop();
    assert.ok(o.error, 'a /todos that always redirects to itself should never count as started');
    assert.ok(o.error.message.startsWith('app did not start in 60s: GET /todos: redirect loop (302 to /todos)'), o.error.message.slice(0, 500));
    assert.match(o.error.message, /TR2-APP-LOG-LINE/, 'the app\'s log follows the message');
  });

  test('an app that never listens gets the connection error', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp('setInterval(() => {}, 1000);');
    const o = await outcome(app, '/todos');
    o.app?.stop();
    assert.ok(o.error, 'nothing listens, so the app should never count as started');
    assert.match(o.error.message, /^app did not start in 60s: GET \/todos: \S/);
    assert.match(o.error.message, /TR2-APP-LOG-LINE/, 'the app\'s log follows the message');
  });

  test('a readyPath that keeps answering a status says that status', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp(`require('node:http').createServer((q, r) => { r.statusCode = 503; r.end('busy'); }).listen(Number(process.env.PORT), '127.0.0.1');`);
    const o = await outcome(app, '/todos');
    o.app?.stop();
    assert.ok(o.error, 'a 503 at /todos is not 2xx, so the app should never count as started');
    assert.match(o.error.message, /^app did not start in 60s: GET \/todos: .*503/);
    assert.match(o.error.message, /TR2-APP-LOG-LINE/, 'the app\'s log follows the message');
  });

  // § Interfaces: `readyPath` is required and must start with `/`.
  test('readyPath is required and must start with /', { timeout: 3 * MIN }, async () => {
    const { app } = fakeApp(`require('node:http').createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end('[]'); }).listen(Number(process.env.PORT), '127.0.0.1');`);
    const none = await outcome(app);
    none.app?.stop();
    assert.ok(none.error, 'startApp(dir) with no readyPath should be refused');
    const bare = await outcome(app, 'todos');
    bare.app?.stop();
    assert.ok(bare.error, 'startApp(dir, "todos") should be refused: readyPath must start with /');
  });
});

// - [ ] `trial/phase4/UI-CONTRACT.md`:
//       - gives a counter example that is no target's action or input;
//       - says that moving between pages stays in the page (no full page load such as `window.location.assign` or
//         `location.href = ...`);
//       - says that panel-frame-ui ships light colours only, so the app supplies its dark values under
//         `[data-theme="dark"]`, and how.
//
//       `node --test dist/phase4-docs.test.js` fails when the contract names a reference spec's counter action,
//       counter input or custom action as code.
describe('UI-CONTRACT.md', () => {
  const contract = () => readFileSync(UI_CONTRACT, 'utf8');
  /** Every counter action, counter input and custom action of the wired targets' reference specs. */
  const specNames = () => {
    const names = new Map();
    for (const t of wiredTargets()) {
      const specs = new Set([refSpecPath(t), join(REPO, targetJson(t).spec)]);
      for (const p of specs) {
        if (!existsSync(p)) continue;
        for (const r of readJson(p).resources ?? []) {
          for (const c of r.counters ?? []) { names.set(c.action, `${t}'s counter action`); names.set(c.input, `${t}'s counter input`); }
          for (const a of r.actions ?? []) names.set(a.name, `${t}'s custom action`);
        }
      }
    }
    return names;
  };
  /** The words written as code in the contract: inline code spans and fenced blocks. */
  const codeWords = (text) => {
    const fenced = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
    const rest = text.replace(/```[^\n]*\n[\s\S]*?```/g, '');
    return new Set([...codeSpans(rest), ...fenced].flatMap((s) => s.split(/[^A-Za-z0-9_]+/)).filter(Boolean));
  };

  test('its counter example is no target\'s counter action, counter input or custom action', () => {
    const text = contract();
    assert.match(text, /counter/, 'the contract should still describe counter actions');
    const words = codeWords(text);
    const hits = [...specNames()].filter(([n]) => words.has(n)).map(([n, what]) => `\`${n}\` (${what})`);
    assert.deepEqual(hits, [], `UI-CONTRACT.md names these as code: ${hits.join(', ')}`);
  });

  test('says that moving between pages stays in the page, with no full page load', () => {
    const text = contract();
    assert.ok(text.includes('window.location.assign'), 'the contract should name window.location.assign as a full page load not to use');
    assert.ok(text.includes('location.href'), 'the contract should name location.href = ... as a full page load not to use');
    assert.match(text, /full page load|page reload|reloads the page/i);
  });

  test('says panel-frame-ui ships light colours only and the app supplies its dark values under [data-theme="dark"]', () => {
    const text = contract();
    const para = text.split(/\n\s*\n/).filter((p) => p.includes('[data-theme="dark"]'));
    assert.ok(para.length, 'the contract should name [data-theme="dark"]');
    assert.ok(para.some((p) => /panel-frame-ui/.test(p) && /light/i.test(p)),
      'the paragraph naming [data-theme="dark"] should say that panel-frame-ui ships light colours only');
  });

  for (const [name, what] of [['adjust', 'counter action'], ['delta', 'counter input'], ['archive', 'custom action']]) {
    test(`dist/phase4-docs.test.js fails naming \`${name}\` (inventory's ${what}) when the contract uses it as code`, async () => {
      const copy = mutableCopy();
      const clean = await run(process.execPath, ['--test', 'dist/phase4-docs.test.js'], { cwd: copy, timeoutMs: 5 * MIN });
      assert.equal(clean.status, 0, `dist/phase4-docs.test.js should pass on this checkout first:\n${tail(clean)}`);
      const file = join(copy, 'trial', 'phase4', 'UI-CONTRACT.md');
      writeFileSync(file, `${readFileSync(file, 'utf8')}\nFor example, \`${name}\` is one.\n`);
      const r = await run(process.execPath, ['--test', 'dist/phase4-docs.test.js'], { cwd: copy, timeoutMs: 5 * MIN });
      assert.notEqual(r.status, 0, `the docs test should fail when UI-CONTRACT.md names \`${name}\` as code:\n${tail(r)}`);
      assert.match(`${r.stdout}${r.stderr}`, new RegExp(`\\b${esc(name)}\\b`), 'the failure should name it');
    });
  }
});
