// The tests of test/app.test.ts that a workspace or audit app adds, per resource:
//   isolation   a row of another workspace is not found (get, update, replace, delete, every action), is not listed
//               (with or without a filter), is not counted by an aggregate, and cannot be named by a ref field
//   audit       each create, update, delete and transition leaves one entry that says who, what and the fields changed
// They use the helpers of that file (make<Name>, input<Name>, call, callAs, userFor), and the two helpers below.
import { hasWorkspaces, type ApiModel, type ModelResource } from "../model/api-model";
import { actionNames, workspaceResourceCases, type WorkspaceCase } from "../model/workspace-cases";
import { tableConst } from "./names";
import { featureLines } from "./render-tests-workspace-rules";

const q = (s: string): string => JSON.stringify(s);

function block(title: string, body: string[]): string[] {
  return [``, `test(${q(title)}, async () => {`, ...body.map((l) => `  ${l}`), `});`];
}

/** The workspace the second person is in. */
export const ELSEWHERE = "other-workspace";

/** The helpers: a call as someone in another workspace, and moving a row there, as a database edit would. */
export function workspaceHelpers(model: ApiModel): string[] {
  const out: string[] = [];
  if (hasWorkspaces(model))
    out.push(
      ``,
      `/** The workspace the second person is in: a row moved there is another workspace's. */`,
      `const ELSEWHERE = ${q(ELSEWHERE)};`,
      ``,
      `/** Calls as "u2" in ELSEWHERE, with the role the operation's rule names. */`,
      `async function callElsewhere(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {`,
      `  return callAs({ ...userFor(method, path), "x-user-id": "u2", "x-workspace": ELSEWHERE }, method, path, body);`,
      `}`,
      ``,
      `/** Moves a row into ELSEWHERE (the workspace exists once u2 has signed in to it). */`,
      `async function moveAway(table: any, id: string): Promise<void> {`,
      `  await callAs({ "x-user-id": "u2", "x-workspace": ELSEWHERE }, "GET", "/api/workspaces");`,
      `  await db.update(table).set({ workspaceId: ELSEWHERE }).where(eq(table.id, id));`,
      `}`,
      ``,
      `/** The ids a list answer holds (a page's items, or the array). */`,
      `const idsOf = (body: unknown): string[] => (Array.isArray(body) ? body : (body as { items: Row[] }).items).map((x: Row) => x.id);`,
    );
  if (model.audit)
    out.push(
      ``,
      `/** The audit entries of one row, newest first, read by someone the audit rule lets in. */`,
      `type Entry = { actorId: string | null; workspaceId: string | null; resource: string; rowId: string; action: string; changed: string[]; before: Row | null; after: Row | null };`,
      `async function entriesOf(resource: string, id: string): Promise<Entry[]> {`,
      `  const r = await callAs({ "x-user-id": "auditor", "x-user-role": ${q(model.audit.readers[0]!)}, "x-workspace": "test-workspace" }, "GET", \`/audit?resource=\${resource}&id=\${id}\`);`,
      `  assert.equal(r.status, 200, JSON.stringify(r.body));`,
      `  return (r.body as { items: Entry[] }).items;`,
      `}`,
    );
  return out;
}

function isolationLines(c: WorkspaceCase, r: ModelResource, model: ApiModel): string[] {
  const T = r.name;
  const path = `/${r.path}`;
  const table = `schema.${tableConst(r.path)}`;
  const ops = new Set(r.operations);
  const at = (id: string): string => `\`${path}/\${${id}}\``;

  switch (c.id) {
    case "isolateRow": {
      const lines = [`const row = await make${T}();`, `await moveAway(${table}, row.id);`];
      if (ops.has("get")) lines.push(`const before = await callElsewhere("GET", ${at("row.id")});`, `assert.equal(before.status, 200, JSON.stringify(before.body));`, `assert.equal((await call("GET", ${at("row.id")})).status, 404);`);
      if (ops.has("update")) {
        lines.push(`assert.equal((await call("PATCH", ${at("row.id")}, await input${T}())).status, 404);`);
        lines.push(`assert.equal((await call("PUT", ${at("row.id")}, await input${T}())).status, 404);`);
      }
      if (ops.has("delete")) lines.push(`assert.equal((await call("DELETE", ${at("row.id")})).status, 404);`);
      for (const name of actionNames(r)) lines.push(`assert.equal((await call("POST", \`${path}/\${row.id}/${name}\`, {})).status, 404, ${q(name)});`);
      lines.push(`const left = (await db.select().from(${table})).filter((x) => x.id === row.id);`, `assert.equal(left.length, 1);`, `assert.equal(left[0]!.workspaceId, ELSEWHERE);`);
      if (ops.has("get")) lines.push(`assert.deepEqual((await callElsewhere("GET", ${at("row.id")})).body, before.body, "nothing a person in another workspace did changed the row");`);
      return block(c.title, lines);
    }
    case "isolateList":
      return block(c.title, [
        `const theirs = await make${T}();`,
        `await moveAway(${table}, theirs.id);`,
        `const mine = await make${T}();`,
        `const here = idsOf((await call("GET", ${q(path)})).body);`,
        `assert.ok(here.includes(mine.id));`,
        `assert.ok(!here.includes(theirs.id));`,
        `const there = idsOf((await callElsewhere("GET", ${q(path)})).body);`,
        `assert.ok(there.includes(theirs.id));`,
        `assert.ok(!there.includes(mine.id));`,
      ]);
    case "isolateFilter": {
      const f = c.field;
      return block(c.title, [
        `const theirs = await make${T}();`,
        `await moveAway(${table}, theirs.id);`,
        `const mine = await make${T}();`,
        `for (const row of [mine, theirs]) {`,
        `  const r = await call("GET", \`${path}?${f}=\${encodeURIComponent(String(row.${f}))}\`);`,
        `  assert.equal(r.status, 200, JSON.stringify(r.body));`,
        `  assert.ok(!idsOf(r.body).includes(theirs.id));`,
        `}`,
      ]);
    }
    case "isolateRef": {
      const f = c.field;
      const p = c.parent;
      const parentTable = `schema.${tableConst(p.path)}`;
      return block(c.title, [
        `const parent = await make${p.name}();`,
        `await moveAway(${parentTable}, parent.id);`,
        `const b = await input${T}();`,
        `b.${f.name} = parent.id;`,
        `const made = await call("POST", ${q(path)}, b);`,
        `assert.equal(made.status, 400, JSON.stringify(made.body));`,
        ...(c.onUpdate ? [`const row = await make${T}();`, `const moved = await call("PATCH", ${at("row.id")}, { ${f.name}: parent.id });`, `assert.equal(moved.status, 400, JSON.stringify(moved.body));`] : []),
      ]);
    }
    case "isolateAggregate": {
      const a = c.aggregate;
      const child = c.child;
      return block(c.title, [
        `const parent = await make${T}();`,
        `const empty = (await call("GET", ${at("parent.id")})).body as Row;`,
        `const b = await input${child.name}();`,
        `b.${a.ref} = parent.id;`,
        `const made = await call("POST", ${q(`/${child.path}`)}, b);`,
        `assert.equal(made.status, 201, JSON.stringify(made.body));`,
        `await moveAway(schema.${tableConst(child.path)}, (made.body as Row).id);`,
        `const now = (await call("GET", ${at("parent.id")})).body as Row;`,
        `assert.deepEqual(now.${a.name}, empty.${a.name});`,
      ]);
    }
    case "isolateUnique":
      return block(c.title, [
        `const b = await input${T}();`,
        `const first = await post(${q(path)}, b);`,
        `await moveAway(${table}, first.id);`,
        `const again = await call("POST", ${q(path)}, b);`,
        `assert.equal(again.status, 201, JSON.stringify(again.body));`,
        `assert.equal((await call("POST", ${q(path)}, b)).status, 409);`,
      ]);
    default:
      return featureLines(c, r, model);
  }
}

function auditLines(c: WorkspaceCase, r: ModelResource, model: ApiModel): string[] {
  const T = r.name;
  const path = `/${r.path}`;
  const at = (id: string): string => `\`${path}/\${${id}}\``;
  switch (c.id) {
    case "auditCreate":
      return block(c.title, [
        `const row = await make${T}();`,
        `const log = await entriesOf(${q(T)}, row.id);`,
        `assert.equal(log.length, 1);`,
        `assert.equal(log[0]!.action, "create");`,
        `assert.equal(log[0]!.actorId, "u1");`,
        `assert.equal(log[0]!.workspaceId, ${hasWorkspaces(model) ? '"test-workspace"' : "null"});`,
        `assert.equal(log[0]!.before, null);`,
        `assert.equal(log[0]!.after?.id, row.id);`,
      ]);
    case "auditUpdate":
      return block(c.title, [
        `const row = await make${T}();`,
        `const body = await input${T}();`,
        ...r.allFields.filter((x) => x.immutable || x.isRef).map((x) => `delete body[${q(x.name)}];`),
        `const r = await call("PATCH", ${at("row.id")}, body);`,
        `assert.equal(r.status, 200, JSON.stringify(r.body));`,
        `const log = await entriesOf(${q(T)}, row.id);`,
        `assert.equal(log[0]!.action, "update");`,
        `assert.equal(log[0]!.actorId, "u1");`,
        `assert.ok(log[0]!.changed.length > 0);`,
        `assert.deepEqual(Object.keys(log[0]!.before ?? {}).sort(), [...log[0]!.changed].sort());`,
        `assert.deepEqual(Object.keys(log[0]!.after ?? {}).sort(), [...log[0]!.changed].sort());`,
        `for (const k of log[0]!.changed) assert.deepEqual(log[0]!.after![k], (r.body as Row)[k] ?? null, k);`,
      ]);
    case "auditDelete":
      return block(c.title, [
        `const row = await make${T}();`,
        `assert.equal((await call("DELETE", ${at("row.id")})).status, 204);`,
        `const log = await entriesOf(${q(T)}, row.id);`,
        `assert.deepEqual(log.map((e) => e.action), ["delete", "create"]);`,
        `assert.equal(log[0]!.before?.id, row.id);`,
        `assert.equal(log[0]!.after, null);`,
      ]);
    case "auditTransition": {
      const t = c.transition;
      return block(c.title, [
        `const row = await make${T}();`,
        `const r = await call("POST", \`${path}/\${row.id}/${t.name}\`);`,
        `assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));`,
        `const log = await entriesOf(${q(T)}, row.id);`,
        `assert.equal(log[0]!.action, ${q(t.name)});`,
        `assert.ok(log[0]!.changed.includes(${q(r.sm!.field)}));`,
        `assert.equal(log[0]!.before?.[${q(r.sm!.field)}], ${q(r.sm!.initial)});`,
      ]);
    }
    default:
      throw new Error(`audit tests: no variant for ${c.id}`);
  }
}

/** The per-resource tests of an app with workspaces or an audit log, from the cases src/model/workspace-cases.ts lists. */
export function workspaceResourceTests(model: ApiModel): string[] {
  return model.resources.flatMap((r) => workspaceResourceCases(r, model).flatMap((c) => (c.id.startsWith("audit") ? auditLines(c, r, model) : isolationLines(c, r, model))));
}
