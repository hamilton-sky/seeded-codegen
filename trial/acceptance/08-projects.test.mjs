import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, APP_DIR } from './harness.mjs';
let app; before(async () => { app = await startApp(APP_DIR, '/projects'); }); after(() => app?.stop());
let n = 0;
const project = async () => { const r = await app.call('POST', '/projects', { name: `Project ${++n}` }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };
const task = async (projectId) => { const r = await app.call('POST', '/tasks', { projectId, title: `Task ${++n}` }); assert.equal(r.status, 201, JSON.stringify(r.body)); return r.body; };
const move = (id, status) => app.call('PATCH', `/tasks/${id}`, { status });
const close = (id) => app.call('POST', `/projects/${id}/close`);
const reopen = (id) => app.call('POST', `/projects/${id}/reopen`);
const statusOf = async (id) => (await app.call('GET', `/tasks/${id}`)).body.status;
const projectStatus = async (id) => (await app.call('GET', `/projects/${id}`)).body.status;
const finish = async (id) => { assert.equal((await move(id, 'doing')).status, 200); assert.equal((await move(id, 'done')).status, 200); };
const hasError = (r) => assert.ok(typeof r.body?.error === 'string' && r.body.error.length > 0, `expected {"error": <message>}, got ${JSON.stringify(r.body)}`);

test('project: a required name; it starts open whatever status the body sends; list and look up', async () => {
  const r = await app.call('POST', '/projects', { name: 'Launch', status: 'closed' });
  assert.equal(r.status, 201); assert.equal(r.body.name, 'Launch'); assert.equal(r.body.status, 'open');
  assert.ok(r.body.id !== undefined && r.body.id !== null);
  const plain = await app.call('POST', '/projects', { name: 'Garden' });
  assert.equal(plain.status, 201); assert.equal(plain.body.status, 'open');
  for (const res of [await app.call('POST', '/projects', {}), await app.call('POST', '/projects', { name: 42 })]) {
    assert.equal(res.status, 400, JSON.stringify(res.body)); hasError(res);
  }
  assert.ok((await app.call('GET', '/projects')).body.some(x => x.id === r.body.id && x.status === 'open'));
  const one = await app.call('GET', `/projects/${r.body.id}`);
  assert.equal(one.status, 200); assert.equal(one.body.name, 'Launch'); assert.equal(one.body.status, 'open');
  const none = await app.call('GET', '/projects/nope'); assert.equal(none.status, 404); hasError(none);
});

test('task: an existing project (else 400) and a required title (else 400)', async () => {
  const p = await project();
  for (const res of [
    await app.call('POST', '/tasks', { projectId: 'nope', title: 'Orphan' }),
    await app.call('POST', '/tasks', { title: 'No project' }),
    await app.call('POST', '/tasks', { projectId: p.id }),
    await app.call('POST', '/tasks', { projectId: p.id, title: 7 }),
  ]) { assert.equal(res.status, 400, JSON.stringify(res.body)); hasError(res); }
  assert.equal((await app.call('GET', `/projects/${p.id}/tasks`)).body.length, 0, 'nothing was stored');
  const r = await app.call('POST', '/tasks', { projectId: p.id, title: 'Write the plan' });
  assert.equal(r.status, 201); assert.equal(r.body.projectId, p.id); assert.equal(r.body.title, 'Write the plan');
  assert.ok(r.body.id !== undefined && r.body.id !== null);
});

test('task: it starts todo, and a status in the create body is ignored', async () => {
  const p = await project();
  const plain = await app.call('POST', '/tasks', { projectId: p.id, title: 'Plain' });
  assert.equal(plain.status, 201); assert.equal(plain.body.status, 'todo');
  for (const status of ['doing', 'done']) {
    const r = await app.call('POST', '/tasks', { projectId: p.id, title: `Sent ${status}`, status });
    assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.status, 'todo');
    assert.equal(await statusOf(r.body.id), 'todo');
  }
});

test('the allowed moves: todo to doing, doing to done, doing back to todo', async () => {
  const p = await project();
  const t = await task(p.id);
  const started = await move(t.id, 'doing'); assert.equal(started.status, 200); assert.equal(started.body.status, 'doing');
  const back = await move(t.id, 'todo'); assert.equal(back.status, 200); assert.equal(back.body.status, 'todo');
  assert.equal((await move(t.id, 'doing')).status, 200);
  const done = await move(t.id, 'done'); assert.equal(done.status, 200); assert.equal(done.body.status, 'done');
  assert.equal(done.body.title, t.title); assert.equal(done.body.projectId, p.id);
  assert.equal(await statusOf(t.id), 'done');
});

test('refused moves: todo straight to done, and anything away from done, are 409 and leave the task as it was', async () => {
  const p = await project();
  const t = await task(p.id);
  const skip = await app.call('PATCH', `/tasks/${t.id}`, { status: 'done', title: 'Skipped ahead' });
  assert.equal(skip.status, 409, JSON.stringify(skip.body)); hasError(skip);
  const now = (await app.call('GET', `/tasks/${t.id}`)).body;
  assert.equal(now.status, 'todo'); assert.equal(now.title, t.title, 'the title did not change either');
  await finish(t.id);
  for (const status of ['todo', 'doing']) {
    const r = await app.call('PATCH', `/tasks/${t.id}`, { status, title: `Reopened as ${status}` });
    assert.equal(r.status, 409, `done to ${status} should be 409`); hasError(r);
    const after = (await app.call('GET', `/tasks/${t.id}`)).body;
    assert.equal(after.status, 'done'); assert.equal(after.title, t.title);
  }
});

test('sending the status a task already has is accepted, and so is a title change alone', async () => {
  const p = await project();
  const t = await task(p.id);
  const same = await app.call('PATCH', `/tasks/${t.id}`, { status: 'todo', title: 'Still to do' });
  assert.equal(same.status, 200); assert.equal(same.body.status, 'todo'); assert.equal(same.body.title, 'Still to do');
  assert.equal((await move(t.id, 'doing')).status, 200);
  assert.equal((await move(t.id, 'doing')).status, 200);
  assert.equal((await move(t.id, 'done')).status, 200);
  const doneAgain = await move(t.id, 'done'); assert.equal(doneAgain.status, 200); assert.equal(doneAgain.body.status, 'done');
  const renamed = await app.call('PATCH', `/tasks/${t.id}`, { title: 'Finished work' });
  assert.equal(renamed.status, 200); assert.equal(renamed.body.title, 'Finished work'); assert.equal(renamed.body.status, 'done');
  assert.equal((await app.call('PATCH', '/tasks/nope', { title: 'x' })).status, 404);
});

test('a status that is not todo, doing or done is 400, on create and on PATCH', async () => {
  const p = await project();
  const t = await task(p.id);
  for (const status of ['blocked', 'Doing', '', 3]) {
    const r = await move(t.id, status); assert.equal(r.status, 400, `PATCH status ${JSON.stringify(status)}`); hasError(r);
  }
  assert.equal(await statusOf(t.id), 'todo');
  const bad = await app.call('POST', '/tasks', { projectId: p.id, title: 'Bad', status: 'blocked' });
  assert.equal(bad.status, 400); hasError(bad);
  assert.equal((await app.call('GET', `/projects/${p.id}/tasks`)).body.length, 1);
});

test('close is 409 while any task is not done, and the project stays open; once every task is done it closes', async () => {
  const p = await project();
  const a = await task(p.id); const b = await task(p.id);
  const todo = await close(p.id); assert.equal(todo.status, 409, 'both are todo'); hasError(todo);
  assert.equal((await move(a.id, 'doing')).status, 200);
  assert.equal((await close(p.id)).status, 409, 'a is doing');
  assert.equal((await move(a.id, 'done')).status, 200);
  const one = await close(p.id); assert.equal(one.status, 409, 'b is still todo'); hasError(one);
  assert.equal(await projectStatus(p.id), 'open');
  await finish(b.id);
  const closed = await close(p.id);
  assert.equal(closed.status, 200, JSON.stringify(closed.body)); assert.equal(closed.body.status, 'closed');
  assert.equal(closed.body.id, p.id); assert.equal(closed.body.name, p.name);
  assert.equal(await projectStatus(p.id), 'closed');
  const empty = await project();
  const r = await close(empty.id); assert.equal(r.status, 200, 'a project with no task closes'); assert.equal(r.body.status, 'closed');
});

test('closing a closed project is 409', async () => {
  const p = await project();
  assert.equal((await close(p.id)).status, 200);
  const again = await close(p.id); assert.equal(again.status, 409); hasError(again);
  assert.equal(await projectStatus(p.id), 'closed');
});

test('adding a task to a closed project is 409, and nothing is stored', async () => {
  const p = await project();
  const t = await task(p.id); await finish(t.id);
  assert.equal((await close(p.id)).status, 200);
  const late = await app.call('POST', '/tasks', { projectId: p.id, title: 'Too late' });
  assert.equal(late.status, 409, JSON.stringify(late.body)); hasError(late);
  const list = (await app.call('GET', `/projects/${p.id}/tasks`)).body;
  assert.equal(list.length, 1); assert.equal(list[0].id, t.id);
  assert.ok(!(await app.call('GET', '/tasks')).body.some(x => x.title === 'Too late'));
});

test('reopen makes a closed project open, and tasks can be added again; reopening an open project is 409', async () => {
  const p = await project();
  const open = await reopen(p.id); assert.equal(open.status, 409); hasError(open);
  assert.equal(await projectStatus(p.id), 'open');
  assert.equal((await close(p.id)).status, 200);
  const r = await reopen(p.id);
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.status, 'open'); assert.equal(r.body.id, p.id);
  assert.equal(await projectStatus(p.id), 'open');
  assert.equal((await app.call('POST', '/tasks', { projectId: p.id, title: 'Back to work' })).status, 201);
  assert.equal((await reopen(p.id)).status, 409, 'it is open again');
  assert.equal((await close(p.id)).status, 409, 'the new task is todo');
});

test('a project\'s tasks are listed under it; unknown projects and tasks are 404', async () => {
  const p = await project(); const other = await project();
  const a = await task(p.id); const b = await task(p.id); await task(other.id);
  const mine = await app.call('GET', `/projects/${p.id}/tasks`);
  assert.equal(mine.status, 200); assert.deepEqual(mine.body.map(x => x.id).sort(), [a.id, b.id].sort());
  assert.ok(mine.body.every(x => x.projectId === p.id));
  assert.equal((await app.call('GET', `/projects/${other.id}/tasks`)).body.length, 1);
  assert.ok((await app.call('GET', '/tasks')).body.some(x => x.id === a.id));
  const one = await app.call('GET', `/tasks/${a.id}`);
  assert.equal(one.status, 200); assert.equal(one.body.title, a.title); assert.equal(one.body.status, 'todo');
  const none = await app.call('GET', '/projects/nope/tasks'); assert.equal(none.status, 404); hasError(none);
  assert.equal((await app.call('GET', '/tasks/nope')).status, 404);
  assert.equal((await close('nope')).status, 404);
  assert.equal((await reopen('nope')).status, 404);
  assert.equal((await app.call('DELETE', '/tasks/nope')).status, 404);
  assert.equal((await app.call('DELETE', '/projects/nope')).status, 404);
});

test('a project that has tasks cannot be deleted (409), done or not, open or closed', async () => {
  const p = await project();
  const t = await task(p.id);
  const busy = await app.call('DELETE', `/projects/${p.id}`); assert.equal(busy.status, 409); hasError(busy);
  await finish(t.id);
  assert.equal((await close(p.id)).status, 200);
  const closed = await app.call('DELETE', `/projects/${p.id}`); assert.equal(closed.status, 409); hasError(closed);
  assert.equal((await app.call('GET', `/projects/${p.id}`)).status, 200);
  assert.equal((await app.call('GET', `/tasks/${t.id}`)).status, 200);
});

test('deletes answer 204 with no body: a task, then its project once it has none', async () => {
  const p = await project();
  const t = await task(p.id);
  const del = await app.call('DELETE', `/tasks/${t.id}`); assert.equal(del.status, 204); assert.equal(del.body, undefined);
  assert.equal((await app.call('GET', `/tasks/${t.id}`)).status, 404);
  assert.equal((await app.call('GET', `/projects/${p.id}/tasks`)).body.length, 0);
  const gone = await app.call('DELETE', `/projects/${p.id}`); assert.equal(gone.status, 204); assert.equal(gone.body, undefined);
  assert.equal((await app.call('GET', `/projects/${p.id}`)).status, 404);
});
