// Written from targets/workspaces/requests.md only. Each test is one fact about how companies share one app without
// seeing each other, and what the history says. People sign up for real (email and password); the app runs the way
// its owner would run it (a secret and a base URL).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';

let app;
const SECRET = 'acceptance-secret-acceptance-secret-01234';
before(async () => { app = await startApp(APP_DIR, '/api/auth/app-config', (port) => ({ NODE_ENV: 'development', AUTH_SECRET: SECRET, AUTH_BASE_URL: `http://127.0.0.1:${port}` })); });
after(() => { app?.stop(); });

let n = 0;
/** One person's browser: a cookie jar and the calls the UI makes. */
function person() {
  let cookie = '';
  const keep = (r) => { for (const c of r.headers.getSetCookie()) { const [pair] = c.split(';'); const [name, ...v] = pair.split('='); const rest = cookie.split('; ').filter((x) => x && !x.startsWith(`${name}=`)); cookie = [...rest, ...(v.join('=') ? [pair] : [])].join('; '); } return r; };
  const send = async (method, path, body) => {
    const r = keep(await fetch(app.base + path, { method, redirect: 'manual', headers: { origin: app.base, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined }));
    const text = await r.text(); let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
    return { status: r.status, body: json };
  };
  return { send };
}
/** Signs up a new person, who is then signed in. */
async function signUp(name) {
  const p = person();
  const email = `${name.toLowerCase()}${++n}-${Date.now()}@example.test`;
  const r = await p.send('POST', '/api/auth/sign-up/email', { email, password: 'correct horse battery', name });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return Object.assign(p, { email, name });
}
const workspaces = async (p) => (await p.send('GET', '/api/workspaces')).body;
const ids = (r) => (Array.isArray(r.body) ? r.body : r.body.items).map((x) => x.id);
const make = async (p, path, body) => { const r = await p.send('POST', path, body); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };

test('signing up gives a workspace of your own, where you are the admin, already open', async () => {
  const ann = await signUp('Ann');
  const w = await workspaces(ann);
  assert.equal(w.items.length, 1);
  assert.equal(w.items[0].role, 'admin');
  assert.equal(w.active, w.items[0].id);
  assert.equal((await person().send('GET', '/projects')).status, 401, 'nobody signed in sees nothing');
});

test('another company never sees, changes, deletes or references your rows, and the same name is free in both', async () => {
  const ann = await signUp('Ann'), bob = await signUp('Bob');
  const alpha = await make(ann, '/projects', { name: 'Alpha', budget: 10 });
  const task = await make(ann, '/tasks', { title: 'Plan', projectId: alpha.id });
  const bobsAlpha = await make(bob, '/projects', { name: 'Alpha' });
  assert.notEqual(bobsAlpha.id, alpha.id, 'two companies may both have an Alpha');
  assert.equal((await ann.send('POST', '/projects', { name: 'Alpha' })).status, 409, 'but not twice in one');

  assert.equal((await bob.send('GET', `/projects/${alpha.id}`)).status, 404);
  assert.equal((await bob.send('GET', `/tasks/${task.id}`)).status, 404);
  assert.equal((await bob.send('PATCH', `/projects/${alpha.id}`, { budget: 99 })).status, 404);
  assert.equal((await bob.send('PUT', `/projects/${alpha.id}`, { name: 'Mine now' })).status, 404);
  assert.equal((await bob.send('DELETE', `/projects/${alpha.id}`)).status, 404);
  assert.equal((await bob.send('POST', `/tasks/${task.id}/start`)).status, 404);
  assert.equal((await bob.send('GET', `/projects/${alpha.id}/tasks`)).status, 404, 'a nested list too');
  assert.deepEqual((await ann.send('GET', `/projects/${alpha.id}`)).body, { ...alpha, taskCount: 1 }, 'nothing Bob did changed it');

  assert.deepEqual(ids(await bob.send('GET', '/projects')), [bobsAlpha.id]);
  assert.deepEqual(ids(await bob.send('GET', '/tasks')), []);
  assert.deepEqual(ids(await bob.send('GET', '/projects?name=Alpha')), [bobsAlpha.id], 'a filter finds only your own');
  assert.deepEqual(ids(await bob.send('GET', '/tasks?title=Plan')), []);
  assert.deepEqual(ids(await ann.send('GET', '/tasks?status=todo')), [task.id]);

  const onHers = await bob.send('POST', '/tasks', { title: 'Sneaky', projectId: alpha.id });
  assert.equal(onHers.status, 400, 'a task cannot be put on another company\'s project');
  const bobsTask = await make(bob, '/tasks', { title: 'Mine', projectId: bobsAlpha.id });
  assert.equal((await bob.send('PATCH', `/tasks/${bobsTask.id}`, { projectId: alpha.id })).status, 400, 'nor moved onto it');
  assert.equal((await bob.send('GET', `/projects/${bobsAlpha.id}`)).body.taskCount, 1, 'a count is of your own tasks');
  assert.equal((await ann.send('GET', `/projects/${alpha.id}`)).body.taskCount, 1);
});

test('a person in two workspaces sees one at a time and switches between them', async () => {
  const ann = await signUp('Ann');
  const first = (await workspaces(ann)).active;
  await make(ann, '/projects', { name: 'Home project' });
  const acme = await make(ann, '/api/workspaces', { name: 'Acme' });
  assert.equal(acme.role, 'admin');
  assert.equal((await workspaces(ann)).active, acme.id, 'a new workspace is the open one');
  assert.deepEqual(ids(await ann.send('GET', '/projects')), [], 'and it starts empty');
  assert.equal((await ann.send('POST', '/api/workspaces/switch', { workspaceId: 'nonsense' })).status, 404);
  assert.equal((await ann.send('POST', '/api/workspaces/switch', { workspaceId: first })).status, 200);
  assert.equal((await ann.send('GET', '/projects')).body.length, 1);
  const bob = await signUp('Bob');
  assert.equal((await bob.send('POST', '/api/workspaces/switch', { workspaceId: first })).status, 404, 'not one you are not in');
});

test('an admin adds a colleague by the email of their account; the colleague is a member with a role of their own here', async () => {
  const ann = await signUp('Ann'), bob = await signUp('Bob');
  const home = (await workspaces(ann)).active;
  const alpha = await make(ann, '/projects', { name: 'Alpha' });
  assert.equal((await ann.send('POST', '/api/workspaces/members', { email: 'nobody@example.test' })).status, 404, 'no such account');
  const added = await ann.send('POST', '/api/workspaces/members', { email: bob.email.toUpperCase() });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal((await bob.send('POST', '/api/workspaces/switch', { workspaceId: home })).status, 200);
  assert.deepEqual(ids(await bob.send('GET', '/projects')), [alpha.id], 'now Bob sees Ann\'s company');
  assert.equal((await bob.send('POST', '/api/workspaces/members', { email: ann.email })).status, 403, 'a member cannot add people');
  assert.equal((await bob.send('DELETE', `/projects/${alpha.id}`)).status, 403, 'only an admin deletes a project');
  assert.equal((await ann.send('DELETE', `/projects/${alpha.id}`)).status, 204);
  assert.equal((await workspaces(bob)).items.find((w) => w.id === home).role, 'member');
});

test('the history says who did what and what the fields were before and after; only an admin reads it', async () => {
  const ann = await signUp('Ann'), bob = await signUp('Bob');
  const home = (await workspaces(ann)).active;
  await ann.send('POST', '/api/workspaces/members', { email: bob.email });
  await bob.send('POST', '/api/workspaces/switch', { workspaceId: home });
  const alpha = await make(ann, '/projects', { name: 'Alpha' });
  const task = await make(bob, '/tasks', { title: 'Plan', projectId: alpha.id });
  assert.equal((await bob.send('POST', `/tasks/${task.id}/start`)).status, 200);
  assert.equal((await bob.send('PATCH', `/tasks/${task.id}`, { title: 'Plan it' })).status, 200);
  assert.equal((await ann.send('POST', '/projects', { name: 'Alpha' })).status, 409);

  const log = (await ann.send('GET', `/audit?resource=Task&id=${task.id}`)).body;
  assert.equal(log.total, 3);
  assert.deepEqual(log.items.map((e) => e.action), ['update', 'start', 'create']);
  const [update, start, create] = log.items;
  assert.equal(create.actorId.length > 0, true);
  assert.notEqual(create.actorId, (await ann.send('GET', '/api/auth/get-session')).body.user.id, 'it was Bob');
  assert.equal(create.workspaceId, home);
  assert.equal(create.before, null);
  assert.equal(create.after.title, 'Plan');
  assert.deepEqual(start.changed, ['status']);
  assert.deepEqual([start.before, start.after], [{ status: 'todo' }, { status: 'doing' }]);
  assert.deepEqual([update.changed, update.before, update.after], [['title'], { title: 'Plan' }, { title: 'Plan it' }]);
  assert.ok(typeof update.at === 'string' && !Number.isNaN(Date.parse(update.at)), 'and when');

  assert.equal((await ann.send('GET', `/audit?resource=Project`)).body.total, 1, 'the refused duplicate left no entry');
  assert.equal((await ann.send('GET', `/audit?user=${create.actorId}`)).body.total, 3, 'filter by who');
  assert.equal((await bob.send('GET', `/audit?resource=Task&id=${task.id}`)).status, 403, 'a member may not read it');
  assert.equal((await person().send('GET', '/audit')).status, 401);
});

test('nobody can change or erase the history, and another company never reads yours', async () => {
  const ann = await signUp('Ann'), eve = await signUp('Eve');
  const alpha = await make(ann, '/projects', { name: 'Alpha' });
  const entry = (await ann.send('GET', `/audit?id=${alpha.id}`)).body.items[0];
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const r = await ann.send(method, '/audit', {});
    assert.ok([404, 405].includes(r.status), `${method} /audit is ${r.status}`);
    const one = await ann.send(method, `/audit/${entry.id ?? alpha.id}`, {});
    assert.ok([404, 405].includes(one.status), `${method} /audit/:id is ${one.status}`);
  }
  assert.equal((await ann.send('DELETE', `/projects/${alpha.id}`)).status, 204);
  assert.equal((await ann.send('GET', `/audit?id=${alpha.id}`)).body.total, 2, 'deleting the row keeps its history');
  assert.equal((await eve.send('GET', `/audit?id=${alpha.id}`)).body.total, 0, 'another company reads nothing of it');
});
