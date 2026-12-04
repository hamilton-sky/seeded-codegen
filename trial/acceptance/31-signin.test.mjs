// Written from targets/signin/requests.md only. Each test is one fact about how people sign in and what that changes.
// The app runs the way its owner would run it (a secret, a base URL, a Google client), with the one test-only addition
// the generator documents: AUTH_TEST_SIGNIN=1 (and a fake OpenID provider standing in for Google).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startApp, APP_DIR } from './harness.mjs';

const REPO = join(import.meta.dirname, '..', '..');
const { startFakeOidc } = await import(pathToFileURL(join(REPO, 'backend-runtime', 'optional', 'fake-oidc.ts')).href);

let oidc, app;
const SECRET = 'acceptance-secret-acceptance-secret-01234';
const appEnv = (port, extra = {}) => ({
  NODE_ENV: 'development', AUTH_SECRET: SECRET, AUTH_BASE_URL: `http://127.0.0.1:${port}`,
  GOOGLE_CLIENT_ID: oidc.clientId, GOOGLE_CLIENT_SECRET: oidc.clientSecret, AUTH_GOOGLE_ISSUER: oidc.issuer,
  AUTH_TEST_SIGNIN: '1', ...extra,
});
before(async () => { oidc = await startFakeOidc({ clientId: 'acc-client', clientSecret: 'acc-secret' }); app = await startApp(APP_DIR, '/topics', (port) => appEnv(port)); });
after(async () => { app?.stop(); await oidc?.close(); });

let n = 0;
/** One person's browser: a cookie jar and the calls the UI makes. */
function person() {
  let cookie = '';
  const keep = (r) => { for (const c of r.headers.getSetCookie()) { const [pair] = c.split(';'); const [name, ...v] = pair.split('='); const rest = cookie.split('; ').filter((x) => x && !x.startsWith(`${name}=`)); cookie = [...rest, ...(v.join('=') ? [pair] : [])].join('; '); } return r; };
  const send = async (method, path, body, extra = {}) => {
    const r = keep(await fetch(app.base + path, { method, redirect: 'manual', headers: { origin: app.base, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...extra }, body: body !== undefined ? JSON.stringify(body) : undefined }));
    const text = await r.text(); let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
    return { status: r.status, body: json, res: r };
  };
  return {
    send,
    who: async () => (await send('GET', '/api/auth/get-session')).body?.user ?? null,
    testSignIn: (id, role = '') => send('POST', '/api/auth/test/sign-in', { id, role }),
    signUp: (email, password = 'correct horse battery', name = 'Test Person') => send('POST', '/api/auth/sign-up/email', { email, password, name }),
    signIn: (email, password) => send('POST', '/api/auth/sign-in/email', { email, password }),
    signOut: () => send('POST', '/api/auth/sign-out', {}),
    /** The whole Google round trip, as a browser does it, as whoever the provider says. */
    google: async (user) => {
      oidc.nextUser = user;
      const begin = await send('POST', '/api/auth/sign-in/social', { provider: 'google', callbackURL: '/ui/' });
      assert.equal(begin.status, 200, JSON.stringify(begin.body));
      const authorized = await fetch(begin.body.url, { redirect: 'manual' });
      const back = await send('GET', new URL(authorized.headers.get('location')).pathname + new URL(authorized.headers.get('location')).search);
      return back;
    },
  };
}
const topic = async (ed) => { const r = await ed.send('POST', '/topics', { name: `Topic ${Date.now()}-${++n}` }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };
const note = (who, topicId, title = 'A note') => who.send('POST', '/notes', { title, text: 'body', topicId });

test('nobody can read the topics but needs to sign in to write a note; a name in a header is not signing in', async () => {
  const anon = person();
  assert.equal((await anon.send('GET', '/topics')).status, 200);
  const ed = person(); await ed.testSignIn('edie', 'editor');
  const t = await topic(ed);
  const r = await note(anon, t.id);
  assert.equal(r.status, 401, JSON.stringify(r.body)); assert.equal(typeof r.body.error, 'string');
  for (const headers of [{ 'x-user-id': 'mallory' }, { 'x-user-id': 'mallory', 'x-user-role': 'editor' }]) {
    const spoof = await anon.send('POST', '/topics', { name: 'Forged' }, headers);
    assert.equal(spoof.status, 401, JSON.stringify(spoof.body));
    assert.equal((await anon.send('POST', '/notes', { title: 'x', topicId: t.id }, headers)).status, 401);
  }
  assert.equal(await anon.who(), null);
});

test('a person creates an account with an email and a password, is signed in, signs out, and signs in again', async () => {
  const pat = person();
  const email = `pat-${Date.now()}@example.test`;
  const up = await pat.signUp(email, 'correct horse battery', 'Pat Lee');
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const me = await pat.who();
  assert.equal(me.email, email); assert.equal(me.name, 'Pat Lee'); assert.equal(me.role, 'member', 'everyone who signs up is a member');
  const ed = person(); await ed.testSignIn('edie', 'editor'); const t = await topic(ed);
  const made = await note(pat, t.id); assert.equal(made.status, 201, JSON.stringify(made.body)); assert.equal(made.body.authorId, me.id);
  assert.equal((await pat.signOut()).status, 200);
  assert.equal(await pat.who(), null);
  assert.equal((await pat.send('GET', `/notes/${made.body.id}`)).status, 401, 'signed out, the note is private again');
  const again = await pat.signIn(email, 'correct horse battery'); assert.equal(again.status, 200);
  assert.equal((await pat.send('GET', `/notes/${made.body.id}`)).status, 200);
});

test('a wrong password and an unknown email are refused in the same words; a weak password and a taken email cannot sign up', async () => {
  const email = `wrong-${Date.now()}@example.test`;
  await person().signUp(email);
  const bad = await person().signIn(email, 'not the password');
  const unknown = await person().signIn(`nobody-${Date.now()}@example.test`, 'not the password');
  assert.equal(bad.status, 401); assert.equal(unknown.status, 401);
  assert.deepEqual(bad.body, unknown.body);
  assert.ok(!bad.res.headers.getSetCookie().some((c) => c.includes('session')), 'no session for a wrong password');
  assert.equal((await person().signUp(`weak-${Date.now()}@example.test`, 'short')).status, 400);
  assert.notEqual((await person().signUp(email)).status, 200, 'the email is taken');
});

test('a person can sign up claiming to be an editor in the request: they are a member anyway', async () => {
  const p = person();
  const r = await p.send('POST', '/api/auth/sign-up/email', { email: `claim-${Date.now()}@example.test`, password: 'correct horse battery', name: 'Claimer', role: 'editor' });
  assert.ok([200, 400].includes(r.status), JSON.stringify(r.body));
  if (r.status === 200) assert.equal((await p.who()).role, 'member');
  assert.equal((await p.send('POST', '/topics', { name: 'Grab' })).status, r.status === 200 ? 403 : 401);
});

test('Continue with Google signs a person in as a member, the same person again next time; a forged callback signs nobody in', async () => {
  const gail = person();
  const back = await gail.google({ sub: `g-${Date.now()}`, email: `gail-${Date.now()}@example.test`, name: 'Gail Google', emailVerified: true });
  assert.equal(back.status, 302); assert.equal(new URL(back.res.headers.get('location'), app.base).pathname, '/ui/');
  const me = await gail.who();
  assert.equal(me.name, 'Gail Google'); assert.equal(me.role, 'member');
  const ed = person(); await ed.testSignIn('edie', 'editor'); const t = await topic(ed);
  assert.equal((await note(gail, t.id, 'From Google')).status, 201);
  await gail.signOut();
  const again = person();
  await again.google(oidc.nextUser);
  assert.equal((await again.who()).id, me.id, 'the same Google account is the same user');
  const mallory = person();
  oidc.nextUser = { sub: 'g-mallory', email: `mallory-${Date.now()}@example.test`, name: 'Mallory', emailVerified: true };
  const begin = await mallory.send('POST', '/api/auth/sign-in/social', { provider: 'google', callbackURL: '/ui/' });
  const code = new URL((await fetch(begin.body.url, { redirect: 'manual' })).headers.get('location'));
  code.searchParams.set('state', 'forged');
  await mallory.send('GET', code.pathname + code.search);
  assert.equal(await mallory.who(), null);
});

test('only an editor adds a topic; a member writes notes that only they and an editor can read; only the writer changes a note', async () => {
  const ed = person(); await ed.testSignIn('edie', 'editor');
  const mia = person(); await mia.testSignIn('mia', 'member');
  const noa = person(); await noa.testSignIn('noa', 'member');
  const denied = await mia.send('POST', '/topics', { name: 'Mine' });
  assert.equal(denied.status, 403, JSON.stringify(denied.body));
  const t = await topic(ed);
  const mine = (await note(mia, t.id, 'Mia private')).body;
  assert.equal(mine.authorId, 'mia');
  assert.equal((await mia.send('GET', `/notes/${mine.id}`)).status, 200);
  assert.equal((await noa.send('GET', `/notes/${mine.id}`)).status, 404, 'another member does not see it');
  const noaList = (await noa.send('GET', '/notes')).body;
  assert.ok(!noaList.some((x) => x.id === mine.id), 'and it is not in their list');
  assert.ok((await ed.send('GET', '/notes')).body.some((x) => x.id === mine.id), 'an editor sees every note');
  assert.equal((await ed.send('PATCH', `/notes/${mine.id}`, { title: 'Edited by editor' })).status, 403, 'an editor cannot change it');
  assert.equal((await mia.send('PATCH', `/notes/${mine.id}`, { title: 'Mia edited' })).status, 200);
  assert.equal((await noa.send('DELETE', `/notes/${mine.id}`)).status, 404);
  assert.equal((await ed.send('DELETE', `/notes/${mine.id}`)).status, 204);
});

test('the sign-in page can learn what is offered, and test sign-in refuses a role the spec does not have', async () => {
  const p = person();
  const cfg = await p.send('GET', '/api/auth/app-config');
  assert.deepEqual(cfg.body, { providers: ['password', 'google'], testSignIn: true });
  assert.equal((await p.testSignIn('zed', 'wizard')).status, 400);
  assert.equal((await p.testSignIn('bad id!', 'member')).status, 400);
});

/** Runs `npm start` with this environment (on top of a bare one) and reports how it ended within a few seconds. */
async function launch(env) {
  const port = await new Promise((res) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
  const bare = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(AUTH_|GOOGLE_|NODE_ENV|PORT)/.test(k)));
  const proc = spawn('npm', ['start', '--silent'], { cwd: APP_DIR, env: { ...bare, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let log = ''; proc.stdout.on('data', (d) => log += d); proc.stderr.on('data', (d) => log += d);
  const exited = new Promise((r) => proc.on('exit', (code) => r(code)));
  const started = (async () => { for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/topics`); return true; } catch { await new Promise((r) => setTimeout(r, 100)); } } return false; })();
  const outcome = await Promise.race([exited.then((code) => ({ code })), started.then((up) => ({ up }))]);
  const result = { ...outcome, log, port };
  if (outcome.up) { try { process.kill(-proc.pid, 'SIGKILL'); } catch {} }
  return result;
}
const good = { AUTH_SECRET: SECRET, AUTH_BASE_URL: 'http://127.0.0.1:1', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' };

test('the app refuses to start, saying what is missing: the Google client, the secret and the base URL in production', async () => {
  const noClient = await launch({ ...good, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' });
  assert.equal(noClient.code, 1, noClient.log); assert.match(noClient.log, /GOOGLE_CLIENT_ID is not set/); assert.match(noClient.log, /GOOGLE_CLIENT_SECRET is not set/);
  const prodNoSecret = await launch({ ...good, NODE_ENV: 'production', AUTH_SECRET: '' });
  assert.equal(prodNoSecret.code, 1, prodNoSecret.log); assert.match(prodNoSecret.log, /AUTH_SECRET is not set/);
  const prodNoBase = await launch({ ...good, NODE_ENV: 'production', AUTH_BASE_URL: '' });
  assert.equal(prodNoBase.code, 1, prodNoBase.log); assert.match(prodNoBase.log, /AUTH_BASE_URL is not set/);
  const shortSecret = await launch({ ...good, AUTH_SECRET: 'short' });
  assert.equal(shortSecret.code, 1); assert.match(shortSecret.log, /AUTH_SECRET is 5 characters/);
});

test('test sign-in cannot be switched on in production, and a production app without it has no way in but the real ones', async () => {
  const refused = await launch({ ...good, NODE_ENV: 'production', AUTH_TEST_SIGNIN: '1' });
  assert.equal(refused.code, 1, refused.log); assert.match(refused.log, /AUTH_TEST_SIGNIN=1 is not allowed with NODE_ENV=production/);
  const issuer = await launch({ ...good, NODE_ENV: 'production', AUTH_GOOGLE_ISSUER: 'http://127.0.0.1:9' });
  assert.equal(issuer.code, 1, issuer.log); assert.match(issuer.log, /AUTH_GOOGLE_ISSUER is for tests/);
  const prod = await startApp(APP_DIR, '/topics', (port) => ({ ...good, NODE_ENV: 'production', AUTH_BASE_URL: `http://127.0.0.1:${port}` }));
  try {
    const call = (m, p, b) => prod.call(m, p, b);
    assert.equal((await call('POST', '/api/auth/test/sign-in', { id: 'edie', role: 'editor' })).status, 404);
    assert.deepEqual((await call('GET', '/api/auth/app-config')).body, { providers: ['password', 'google'], testSignIn: false });
    assert.equal((await call('POST', '/topics', { name: 'Nope' })).status, 401);
  } finally { prod.stop(); }
});
