// Happy path (spec.md § Happy path), end to end through the CLI and the running app.
// Needs network (the CLI runs `npm install`). The spec is examples/http/inventory.spec.json with an immutable
// `archived` boolean and, on Item, `"hooks": ["beforeUpdate"], "actions": [{ "name": "archive" }]`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  KEEP, LONG, MANIFEST, REPO, copyApp, dashLines, generate, lines, listFiles, out, readJson, readGenerated, rendered, sha256, startApp, uniq,
} from './helpers.mjs';

const STUB = 'src/server/item.custom.ts';
const ROUTER = 'src/server/item-router.ts';

function itemSpec({ color = false } = {}) {
  const s = readJson(join(REPO, 'examples', 'http', 'inventory.spec.json'));
  const item = s.resources[0];
  item.fields.push({ name: 'archived', type: 'boolean', default: false, immutable: true });
  if (color) item.fields.push({ name: 'color', type: 'string', optional: true });
  item.hooks = ['beforeUpdate'];
  item.actions = [{ name: 'archive' }];
  return s;
}

/** The person's hand-written rules: archive sets archived; an archived item cannot be updated or adjusted. */
const MY_RULES = `import { eq } from "drizzle-orm";
import * as schema from "../db/schema.ts";
import { HttpError } from "./http.ts";

export async function beforeUpdate(row: any, _change: any, _ctx: any): Promise<void> {
  if (row.archived) throw new HttpError(409, "an archived item cannot be changed");
}

export async function archive(row: any, _body: unknown, ctx: any): Promise<any> {
  const [updated] = await ctx.db.update(schema.items).set({ archived: true }).where(eq(schema.items.id, row.id)).returning();
  return updated;
}
`;

const fileSnap = (dir) => {
  const snap = {};
  for (const f of listFiles(dir, ['node_modules', 'drizzle', 'package-lock.json', MANIFEST])) snap[f] = sha256(readFileSync(join(dir, f)));
  return snap;
};

test('happy path: stub, 501, hand-written rules, a spec change that keeps them, an edit refused then allowed', LONG, async () => {
  // 1. Generate: stub written and announced, manifest written, gate passed.
  const g = await generate(itemSpec());
  const dir = g.dir;
  assert.ok(lines(g.stdout).includes(`wrote stub: ${STUB}`), `the CLI should print "wrote stub: ${STUB}"; got:\n${g.stdout}`);
  assert.ok(JSON.parse(readGenerated(dir, MANIFEST)).files, 'the CLI should write .codegen-manifest.json');
  assert.match(lastOk(g.stdout), /^ok: /, 'the CLI should end with ok: ...');

  // 2. The stub action answers 501 with the message naming the action and the file.
  let app = await startApp(dir);
  let id;
  try {
    const it = await app.call('POST', '/items', { sku: uniq('SKU'), name: 'Bolt', quantity: 4 });
    assert.equal(it.status, 201, it.text);
    id = it.body.id;
    const r = await app.call('POST', `/items/${id}/archive`, {});
    assert.equal(r.status, 501, `the stub archive should answer 501; got ${r.status} ${r.text}`);
    assert.deepEqual(r.body, { error: `archive is not implemented: write it in ${STUB}` });
  } finally { app.stop(); }

  // 3. The person writes the handler and the hook: archive answers 200, then an adjust answers the hook's 409.
  writeFileSync(join(dir, STUB), MY_RULES);
  app = await startApp(dir);
  try {
    const it = (await app.call('POST', '/items', { sku: uniq('SKU'), name: 'Nut', quantity: 4 })).body;
    const a = await app.call('POST', `/items/${it.id}/archive`, {});
    assert.equal(a.status, 200, `archive should answer 200; got ${a.status} ${a.text}`);
    assert.equal(a.body.archived, true);
    const adj = await app.call('POST', `/items/${it.id}/adjust`, { delta: 1 });
    assert.deepEqual([adj.status, adj.body], [409, { error: 'an archived item cannot be changed' }], 'adjusting an archived item should answer the hook\'s 409');
    assert.equal((await app.call('GET', `/items/${it.id}`)).body.quantity, 4);
  } finally { app.stop(); }

  // 4. The spec gains a field: the custom file is byte-identical, exactly the files the field explains change,
  //    a new migration appears, ok.
  const before = fileSnap(dir);
  const migrations = listFiles(join(dir, 'drizzle')).filter((f) => f.endsWith('.sql'));
  const g2 = await generate(itemSpec({ color: true }), { dir });
  assert.equal(readFileSync(join(dir, STUB), 'utf8'), MY_RULES, 'the custom file should be byte-identical');
  const after = fileSnap(dir);
  const changed = Object.keys({ ...before, ...after }).filter((p) => before[p] !== after[p]).sort();
  const oldR = rendered(itemSpec()), newR = rendered(itemSpec({ color: true }));
  const explained = [...new Set([...oldR.keys(), ...newR.keys()])].filter((p) => oldR.get(p) !== newR.get(p)).sort();
  assert.deepEqual(changed, explained, 'the changed files should be exactly the generated files the new field explains');
  for (const p of ['src/shared/item.ts', 'src/db/item-schema.ts']) assert.ok(changed.includes(p), `${p} should change`);
  const added = listFiles(join(dir, 'drizzle')).filter((f) => f.endsWith('.sql') && !migrations.includes(f));
  assert.equal(added.length, 1, 'a new migration should appear');
  assert.match(lastOk(g2.stdout), /^ok: /);

  // 5. A hand edit of the router is refused (exit 4 naming it); listing it in .codegen-keep (or --force) lets
  //    the regeneration through.
  writeFileSync(join(dir, ROUTER), readFileSync(join(dir, ROUTER), 'utf8') + '\n// my change\n');
  const refused = await generate(itemSpec({ color: true }), { dir, expect: 4 });
  assert.ok(dashLines(refused).some((l) => l.includes(ROUTER)), `the refusal should name ${ROUTER}; got:\n${out(refused)}`);
  const kept = copyApp(dir);
  writeFileSync(join(kept, KEEP), `${ROUTER}\n`);
  await generate(itemSpec({ color: true }), { dir: kept, expect: 0 });
  assert.match(readFileSync(join(kept, ROUTER), 'utf8'), /\/\/ my change/, 'the kept router should keep the edit');
  await generate(itemSpec({ color: true }), { dir, force: true, expect: 0 });
  assert.doesNotMatch(readFileSync(join(dir, ROUTER), 'utf8'), /\/\/ my change/, '--force should overwrite the edited router');
});

const lastOk = (stdout) => lines(stdout.trim()).filter((l) => l.startsWith('ok: ')).at(-1) ?? lines(stdout.trim()).at(-1) ?? '';
