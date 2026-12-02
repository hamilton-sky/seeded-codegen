// Story 8: Project tasks target.
//
// The rules the reference app is held to are spec.md § Interfaces, "The three targets' requests": the common rules and
// the projects rules. The reference app is built as accept-backend builds it.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCEPT_BACKEND, ACCEPT_UI, MIN, REPO, STEPPER_MJS, dist, exclusive, existsSync, join, lines, node, readJson,
  referenceApp, tail,
} from './helpers.mjs';
import { assertRequestsName, assertStatusesNamed, assertTargetFiles } from './targets.mjs';

const T = 'projects';

// - [ ] `targets/projects/` is wired like booking (Interfaces): `trial/acceptance/08-projects.test.mjs` and
//       `workflows/projects_workflow.json`.
describe('targets/projects/ is wired like booking', () => {
  test('target.json, requests.md, spec.json, custom files and workflows/projects_workflow.json', () => {
    assertTargetFiles(T, { acceptance: 'trial/acceptance/08-projects.test.mjs', workflow: 'projects_workflow' });
  });

  test('spec.json is a valid house spec with the close and reopen actions on projects, and hooks', () => {
    assert.ok(existsSync(join(REPO, 'targets', T, 'spec.json')), `targets/${T}/spec.json should exist`);
    const spec = readJson(join(REPO, 'targets', T, 'spec.json'));
    assert.deepEqual(dist('http/spec.js').validateHouseSpec(spec), []);
    const projects = spec.resources.find((r) => r.path === 'projects');
    assert.ok(projects, 'the spec should have a projects resource');
    for (const a of ['close', 'reopen']) assert.ok((projects.actions ?? []).some((x) => x.name === a), `projects should have the ${a} action`);
    assert.ok(spec.resources.some((r) => r.path === 'tasks'), 'the spec should have a tasks resource');
    assert.ok(spec.resources.some((r) => (r.hooks ?? []).length > 0), 'the reference spec should declare hooks');
  });

  test('requests.md states the rules, every name in backticks', () => {
    assertRequestsName(T, ['/projects', '/tasks', 'name', 'status', 'open', 'closed', 'projectId', 'title', 'todo', 'doing',
      'done', 'close', 'reopen', 'id', 'error']);
    assertStatusesNamed(T, [201, 200, 204, 400, 404, 409]);
  });
});

describe('the reference projects app keeps the projects rules', () => {
  const ref = referenceApp(T, '/projects');
  before(async () => { await ref.start(); }, { timeout: 20 * MIN });
  after(() => ref.stop());
  let n = 0;
  const isError = (r) => assert.ok(r.body && typeof r.body.error === 'string' && r.body.error.length > 0, `an error answers {"error": <message>}, got ${r.text}`);
  const project = async () => {
    const r = await ref.call('POST', '/projects', { name: `Project ${++n}` });
    assert.equal(r.status, 201, r.text);
    return r.body;
  };
  const task = async (projectId, extra = {}) => {
    const r = await ref.call('POST', '/tasks', { projectId, title: `Task ${++n}`, ...extra });
    assert.equal(r.status, 201, r.text);
    return r.body;
  };
  const move = (id, status) => ref.call('PATCH', `/tasks/${id}`, { status });
  const statusOf = async (id) => (await ref.call('GET', `/tasks/${id}`)).body.status;

  test('a project has a required name and starts open', async () => {
    ref.need();
    const r = await ref.call('POST', '/projects', { name: 'Launch' });
    assert.equal(r.status, 201);
    assert.equal(r.body.status, 'open');
    assert.equal(r.body.name, 'Launch');
    assert.ok(r.body.id !== undefined && r.body.id !== null, 'the server picks the id');
    const bad = await ref.call('POST', '/projects', {});
    assert.equal(bad.status, 400);
    isError(bad);
  });

  test('projects: list, look up and delete (204, no body); one with tasks cannot be deleted (409)', async () => {
    ref.need();
    const empty = await project();
    assert.ok((await ref.call('GET', '/projects')).body.some((x) => x.id === empty.id));
    assert.equal((await ref.call('GET', `/projects/${empty.id}`)).status, 200);
    const del = await ref.call('DELETE', `/projects/${empty.id}`);
    assert.equal(del.status, 204);
    assert.equal(del.text, '');
    assert.equal((await ref.call('GET', `/projects/${empty.id}`)).status, 404);
    const busy = await project();
    await task(busy.id);
    const refused = await ref.call('DELETE', `/projects/${busy.id}`);
    assert.equal(refused.status, 409);
    isError(refused);
  });

  test('a task needs an existing project (else 400) and a title (else 400), and starts todo whatever the body says', async () => {
    ref.need();
    const p = await project();
    for (const [what, body] of [['an unknown project', { projectId: 'no-such-project', title: 'x' }], ['no project', { title: 'x' }], ['no title', { projectId: p.id }]]) {
      const r = await ref.call('POST', '/tasks', body);
      assert.equal(r.status, 400, `${what} should be 400`);
      isError(r);
    }
    const t = await task(p.id, { status: 'done' });
    assert.equal(t.status, 'todo');
    assert.equal(t.projectId, p.id);
  });

  test('tasks: GET /tasks, /tasks/<id>, /projects/<id>/tasks (404 for an unknown project), PATCH a title, DELETE', async () => {
    ref.need();
    const p = await project();
    const t = await task(p.id);
    assert.ok((await ref.call('GET', '/tasks')).body.some((x) => x.id === t.id));
    assert.equal((await ref.call('GET', `/tasks/${t.id}`)).status, 200);
    const of = await ref.call('GET', `/projects/${p.id}/tasks`);
    assert.equal(of.status, 200);
    assert.deepEqual(of.body.map((x) => x.id), [t.id]);
    assert.equal((await ref.call('GET', '/projects/no-such-project/tasks')).status, 404);
    const renamed = await ref.call('PATCH', `/tasks/${t.id}`, { title: 'Renamed' });
    assert.equal(renamed.status, 200);
    assert.equal(renamed.body.title, 'Renamed');
    const del = await ref.call('DELETE', `/tasks/${t.id}`);
    assert.equal(del.status, 204);
    assert.equal((await ref.call('GET', `/tasks/${t.id}`)).status, 404);
  });

  test('a status that is not todo, doing or done is 400', async () => {
    ref.need();
    const t = await task((await project()).id);
    const r = await move(t.id, 'blocked');
    assert.equal(r.status, 400);
    isError(r);
    assert.equal(await statusOf(t.id), 'todo');
  });

  test('the allowed moves are todo→doing, doing→done and doing→todo; sending the same status is accepted', async () => {
    ref.need();
    const t = await task((await project()).id);
    assert.equal((await move(t.id, 'todo')).status, 200, 'the status it already has');
    assert.equal((await move(t.id, 'doing')).status, 200);
    assert.equal((await move(t.id, 'todo')).status, 200);
    assert.equal((await move(t.id, 'doing')).status, 200);
    assert.equal((await move(t.id, 'doing')).status, 200, 'the status it already has');
    const done = await move(t.id, 'done');
    assert.equal(done.status, 200);
    assert.equal(done.body.status, 'done');
    assert.equal((await move(t.id, 'done')).status, 200, 'the status it already has');
  });

  test('any other move is 409, and the task stays as it was', async () => {
    ref.need();
    const t = await task((await project()).id);
    const skip = await ref.call('PATCH', `/tasks/${t.id}`, { status: 'done', title: 'Skipped ahead' });
    assert.equal(skip.status, 409, 'todo→done is not an allowed move');
    isError(skip);
    const now = (await ref.call('GET', `/tasks/${t.id}`)).body;
    assert.equal(now.status, 'todo');
    assert.equal(now.title, t.title, 'the task is unchanged');
    assert.equal((await move(t.id, 'doing')).status, 200);
    assert.equal((await move(t.id, 'done')).status, 200);
    for (const s of ['doing', 'todo']) {
      const r = await move(t.id, s);
      assert.equal(r.status, 409, `done→${s} is not an allowed move`);
      assert.equal(await statusOf(t.id), 'done');
    }
  });

  test('close is 409 while any task is not done, then closes; closing again is 409; no task joins a closed project', async () => {
    ref.need();
    const p = await project();
    const a = await task(p.id);
    const b = await task(p.id);
    await move(a.id, 'doing');
    await move(a.id, 'done');
    const early = await ref.call('POST', `/projects/${p.id}/close`);
    assert.equal(early.status, 409, 'b is still todo');
    isError(early);
    assert.equal((await ref.call('GET', `/projects/${p.id}`)).body.status, 'open');
    await move(b.id, 'doing');
    await move(b.id, 'done');
    const closed = await ref.call('POST', `/projects/${p.id}/close`);
    assert.equal(closed.status, 200);
    assert.equal(closed.body.status, 'closed');
    assert.equal((await ref.call('POST', `/projects/${p.id}/close`)).status, 409);
    const late = await ref.call('POST', '/tasks', { projectId: p.id, title: 'Too late' });
    assert.equal(late.status, 409, 'adding a task to a closed project is 409');
    isError(late);
    assert.equal((await ref.call('GET', `/projects/${p.id}/tasks`)).body.length, 2);
  });

  test('a project with no tasks closes', async () => {
    ref.need();
    const p = await project();
    const r = await ref.call('POST', `/projects/${p.id}/close`);
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'closed');
  });

  test('reopen makes a closed project open; reopening an open project is 409', async () => {
    ref.need();
    const p = await project();
    const open = await ref.call('POST', `/projects/${p.id}/reopen`);
    assert.equal(open.status, 409);
    isError(open);
    assert.equal((await ref.call('POST', `/projects/${p.id}/close`)).status, 200);
    const r = await ref.call('POST', `/projects/${p.id}/reopen`);
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'open');
    assert.equal((await ref.call('POST', '/tasks', { projectId: p.id, title: 'Back to work' })).status, 201);
    assert.equal((await ref.call('POST', '/projects/no-such-project/reopen')).status, 404);
  });
});

// - [ ] `node trial/accept-backend.mjs projects` prints `projects: <N> passed, 0 failed`, and `node trial/accept-ui.mjs
//       projects` passes `projects_workflow`.
test('node trial/accept-backend.mjs projects passes', { timeout: 120 * MIN }, async () => {
  assert.ok(existsSync(join(REPO, 'trial', 'acceptance', '08-projects.test.mjs')), 'trial/acceptance/08-projects.test.mjs should exist');
  const r = await exclusive(() => node(ACCEPT_BACKEND, [T], { timeoutMs: 60 * MIN }));
  assert.equal(r.status, 0, tail(r));
  const m = lines(r.stdout).map((l) => /^projects: (\d+) passed, 0 failed$/.exec(l)).find(Boolean);
  assert.ok(m && Number(m[1]) > 0, `expected "projects: <N> passed, 0 failed" in:\n${r.stdout}`);
});

test('node trial/accept-ui.mjs projects passes projects_workflow, which trial/stepper.mjs validate reports valid', { timeout: 120 * MIN }, async () => {
  const wf = join(REPO, 'targets', T, 'workflows', 'projects_workflow.json');
  assert.ok(existsSync(wf), 'targets/projects/workflows/projects_workflow.json should exist');
  const v = await node(STEPPER_MJS, ['validate', '--spec', join(REPO, 'targets', T, 'spec.json'), '--name', T, wf], { timeoutMs: 10 * MIN });
  assert.equal(v.status, 0, tail(v));
  assert.ok(lines(v.stdout).includes('projects_workflow: valid'), v.stdout);
  const r = await exclusive(() => node(ACCEPT_UI, [T], { timeoutMs: 90 * MIN }));
  assert.equal(r.status, 0, tail(r));
  assert.ok(lines(r.stdout).some((l) => /^projects: \d+ workflows passed, 0 failed, \d+ screenshots$/.test(l)), r.stdout);
  assert.match(r.stdout, /^\s*projects_workflow: passed$/m, 'projects_workflow should pass');
});
