// The tests a generated Python app with workspaces or an audit log adds, the counterparts of src/backend/render-workspace-tests.ts:
//   tests/test_workspaces.py       create, switch and add people to workspaces (the routes of server/workspaces.py)
//   tests/test_workspace_scope.py  a guard that reads the generated routers: every query on a resource goes through scoped()
//   tests/test_audit.py            the audit log's own rules: append-only, same transaction, who may read it
// Each test is a case of src/model/workspace-cases.ts under its title (the docstring). The isolation of every resource's
// operations and the audit entry of every write are in tests/test_app.py (render-pytest-workspace-cases.ts).
import { hasWorkspaces, type ApiModel } from "../../model/api-model";
import { AUDIT_TITLES, SCOPE_TITLES, WORKSPACE_TITLES, auditCases, workspaceCases, type AuditCaseId, type WorkspaceCaseId } from "../../model/workspace-cases";
import { HEADER } from "./render-pydantic";
import { moduleName, pyStr, testName } from "./names";

/** The app on its own database, the one person and the calls the standalone tests make (one cookie per person; with an auth proxy, the headers it sets). */
function startHelpers(login: boolean, extraImports: string[] = []): string[] {
  const plain = extraImports.filter((l) => l.startsWith("import "));
  const from = [`from fastapi.testclient import TestClient`, `from server.app import create_app`, `from server.db import Database, open_db`, ...extraImports.filter((l) => l.startsWith("from ")), ...(login ? [`from tests.support.env import app_env`] : [])];
  const module = (l: string): string => l.split(" ")[1]!;
  const server = from.filter((l) => !l.startsWith("from fastapi")).sort((a, b) => (module(a) < module(b) ? -1 : 1));
  return [
    `import typing`,
    `from collections.abc import Iterator`,
    `from contextlib import contextmanager`,
    ``,
    ...(login ? [`import httpx2`] : []),
    ...plain,
    `from fastapi.testclient import TestClient`,
    ``,
    ...server.filter((l) => l !== `from fastapi.testclient import TestClient`),
    ``,
    ...(login ? [`#: Where the tests reach the app: TestClient's own address, which is also AUTH_BASE_URL.`, `BASE = "http://testserver"`, ``] : []),
    `type Row = dict[str, typing.Any]`,
    ``,
    ``,
    `class Reply(typing.NamedTuple):`,
    `    """An answer: its status and its JSON body (None when it has none)."""`,
    ``,
    `    status: int`,
    `    body: typing.Any`,
    ``,
    ``,
    `class Started(typing.NamedTuple):`,
    `    """An app and its database."""`,
    ``,
    `    client: TestClient`,
    `    db: Database`,
    ``,
    ``,
    `@contextmanager`,
    `def running() -> Iterator[Started]:`,
    login ? `    """An app on its own in-memory database, reached at AUTH_BASE_URL like a deployed one."""` : `    """An app on its own in-memory database."""`,
    `    db = open_db(None)`,
    `    try:`,
    login ? `        with TestClient(create_app(db, {**app_env(), "AUTH_BASE_URL": BASE}), raise_server_exceptions=False) as client:` : `        with TestClient(create_app(db), raise_server_exceptions=False) as client:`,
    `            yield Started(client, db)`,
    `    finally:`,
    `        db.close()`,
    ``,
    ``,
    `def send(client: TestClient, method: str, path: str, body: Row | None = None, headers: dict[str, str] | None = None) -> Reply:`,
    login ? `    """One request as a browser on the app's own page sends it: the origin, and only the cookie given."""` : `    """One request with exactly these headers (the auth proxy's x-user-id and x-user-role)."""`,
    `    client.cookies.clear()`,
    ...(login ? [`    sent = {"origin": BASE, **(headers or {})}`] : [`    sent = headers or {}`]),
    `    r = client.request(method, path, headers=sent) if body is None else client.request(method, path, headers=sent, json=body)`,
    `    return Reply(r.status_code, r.json() if r.content else None)`,
    ``,
    ``,
    ...(login
      ? [
          `def cookie_of(r: httpx2.Response) -> str:`,
          `    """The cookies a response sets, as a Cookie header."""`,
          `    return "; ".join(c.split(";")[0] for c in r.headers.get_list("set-cookie"))`,
          ``,
          ``,
        ]
      : []),
    `class Person(typing.NamedTuple):`,
    `    """One person's browser: ${login ? "the session cookie test sign-in gave them" : "the headers an auth proxy sends for them"}, and the calls it makes."""`,
    ``,
    `    client: TestClient`,
    `    headers: dict[str, str]`,
    ``,
    `    def call(self, method: str, path: str, body: Row | None = None) -> Reply:`,
    `        """A call as them."""`,
    `        return send(self.client, method, path, body, self.headers)`,
    ``,
    ``,
    ...(login
      ? [
          `def sign_in(client: TestClient, user: str, role: str = "", workspace: str | None = None) -> Person:`,
          `    """Signs \`user\` in through test sign-in, in \`workspace\` when one is named."""`,
          `    payload: dict[str, str] = {"id": user, "role": role}`,
          `    if workspace is not None:`,
          `        payload["workspace"] = workspace`,
          `    client.cookies.clear()`,
          `    r = client.post("/api/auth/test/sign-in", json=payload, headers={"origin": BASE})`,
          `    assert r.status_code == 200, r.text`,
          `    cookie = cookie_of(r)`,
          `    client.cookies.clear()`,
          `    return Person(client, {"cookie": cookie})`,
        ]
      : [
          `def sign_in(client: TestClient, user: str, role: str = "") -> Person:`,
          `    """Who the app is told is calling, as an auth proxy would: the x-user-id and x-user-role headers."""`,
          `    return Person(client, {"x-user-id": user, **({"x-user-role": role} if role else {})})`,
        ]),
  ];
}

/** tests/test_workspaces.py. */
export function renderPyWorkspaceTests(model: ApiModel): string {
  const auth = model.auth!;
  const role = auth.roles.find((r) => r !== "admin") ?? null;
  const used = new Set<string>();
  const bodies: Record<WorkspaceCaseId, string[]> = {
    nobody: [
      `with running() as app:`,
      `    assert send(app.client, "GET", "/api/workspaces").status == 401`,
      `    assert send(app.client, "POST", "/api/workspaces", {"name": "Mine"}).status == 401`,
      `    assert send(app.client, "POST", "/api/workspaces/switch", {"workspaceId": "x"}).status == 401`,
      `    assert send(app.client, "GET", "/api/workspaces/members").status == 401`,
      `    assert send(app.client, "POST", "/api/workspaces/members", {"email": "a@b.test"}).status == 401`,
    ],
    create: [
      `with running() as app:`,
      `    ann = sign_in(app.client, "ann")`,
      `    assert ann.call("POST", "/api/workspaces", {"name": "   "}).status == 400`,
      `    assert ann.call("POST", "/api/workspaces", {"name": "x" * 61}).status == 400`,
      `    assert ann.call("POST", "/api/workspaces", {}).status == 400`,
      `    made = ann.call("POST", "/api/workspaces", {"name": "Acme"})`,
      `    assert made.status == 201, made.body`,
      `    assert made.body["name"] == "Acme"`,
      `    assert made.body["role"] == "admin"`,
      `    now = mine(ann)`,
      `    assert now["active"] == made.body["id"]`,
      `    assert sorted(w["name"] for w in now["items"]) == ["Acme", "test-workspace"]`,
      `    assert next(w for w in now["items"] if w["id"] == made.body["id"])["role"] == "admin"`,
      `    members = ann.call("GET", "/api/workspaces/members")`,
      `    assert [[m["userId"], m["role"]] for m in members.body] == [["ann", "admin"]]`,
    ],
    switching: [
      `with running() as app:`,
      `    ann = sign_in(app.client, "ann")`,
      `    acme = ann.call("POST", "/api/workspaces", {"name": "Acme"}).body`,
      `    other = sign_in(app.client, "bob", "", "bobs-workspace")`,
      `    bobs = next(w for w in mine(other)["items"] if w["id"] == "bobs-workspace")`,
      `    refused = ann.call("POST", "/api/workspaces/switch", {"workspaceId": bobs["id"]})`,
      `    assert refused.status == 404, "a workspace the person is not in looks like one that does not exist"`,
      `    assert ann.call("POST", "/api/workspaces/switch", {"workspaceId": "no-such-workspace"}).status == 404`,
      `    assert ann.call("POST", "/api/workspaces/switch", {}).status == 400`,
      `    assert mine(ann)["active"] == acme["id"], "a refused switch changes nothing"`,
      `    second = sign_in(app.client, "ann")`,
      `    assert mine(second)["active"] == "test-workspace", "a new session opens their first workspace"`,
      `    back = ann.call("POST", "/api/workspaces/switch", {"workspaceId": "test-workspace"})`,
      `    assert back.status == 200, back.body`,
      `    assert mine(ann)["active"] == "test-workspace"`,
      `    assert mine(second)["active"] == "test-workspace"`,
      `    assert second.call("POST", "/api/workspaces/switch", {"workspaceId": acme["id"]}).status == 200`,
      `    assert mine(ann)["active"] == "test-workspace", "switching in one session does not move the other"`,
      `    assert mine(second)["active"] == acme["id"]`,
    ],
    members: [
      `with running() as app:`,
      `    ann = sign_in(app.client, "ann")`,
      `    acme = ann.call("POST", "/api/workspaces", {"name": "Acme"}).body`,
      `    bob = sign_in(app.client, "bob", "", "bobs-workspace")`,
      ``,
      `    def add(p: Person, body: Row) -> Reply:`,
      `        return p.call("POST", "/api/workspaces/members", body)`,
      ``,
      `    assert add(ann, {"email": "nobody@example.test"}).status == 404, "no account with that email"`,
      `    assert add(ann, {"email": "bob@test.invalid", "role": "no-such-role"}).status == 400`,
      `    assert add(ann, {}).status == 400`,
      `    added = add(ann, {"email": "Bob@Test.Invalid"${role === null ? "" : `, "role": ${pyStr(role)}`}})`,
      `    assert added.status == 201, added.body`,
      `    assert add(ann, {"email": "bob@test.invalid"${role === null ? `, "role": None` : `, "role": ${pyStr(role)}`}}).status == 200, "adding again changes the role, it does not add twice"`,
      `    members = ann.call("GET", "/api/workspaces/members").body`,
      `    assert sorted(m["userId"] for m in members) == ["ann", "bob"]`,
      `    assert any(w["id"] == acme["id"] for w in mine(bob)["items"]), "it shows in their workspaces"`,
      `    assert bob.call("POST", "/api/workspaces/switch", {"workspaceId": acme["id"]}).status == 200`,
      `    assert add(bob, {"email": "ann@test.invalid"}).status == 403, "only an admin adds people"`,
      `    carl = sign_in(app.client, "carl", "", "carls-workspace")`,
      `    assert add(carl, {"email": "ann@test.invalid"}).status == 403, "even in a workspace of their own, a role-less member is not an admin"`,
      `    assert bob.call("GET", "/api/workspaces/members").status == 200, "a member sees who is in the workspace"`,
    ],
    signUp: [
      `with running() as app:`,
      `    app.client.cookies.clear()`,
      `    up = app.client.post("/api/auth/sign-up/email", json={"email": "pat@example.test", "password": "correct horse battery", "name": "Pat"}, headers={"origin": BASE})`,
      `    assert up.status_code == 200, up.text`,
      `    body = send(app.client, "GET", "/api/workspaces", None, {"cookie": cookie_of(up)}).body`,
      `    assert len(body["items"]) == 1`,
      `    assert body["items"][0]["name"] == "Pat's workspace"`,
      `    assert body["items"][0]["role"] == "admin"`,
      `    assert body["active"] == body["items"][0]["id"]`,
      `    again = app.client.post("/api/auth/sign-in/email", json={"email": "pat@example.test", "password": "correct horse battery"}, headers={"origin": BASE})`,
      `    second = send(app.client, "GET", "/api/workspaces", None, {"cookie": cookie_of(again)}).body`,
      `    assert len(second["items"]) == 1, "signing in again does not make another"`,
    ],
  };
  const out: string[] = [
    HEADER,
    ``,
    `Workspaces: create, switch and add people, the counterpart of the TypeScript app's test/workspaces.test.ts: one test per`,
    `test there, its docstring that test's title. The isolation of each resource is in test_app.py.`,
    `"""`,
    ``,
    ...startHelpers(true),
    ``,
    ``,
    `def mine(p: Person) -> Row:`,
    `    """The person's workspaces and the one that is open: GET /api/workspaces."""`,
    `    body: Row = p.call("GET", "/api/workspaces").body`,
    `    return body`,
  ];
  for (const c of workspaceCases(model)) out.push(``, ``, `def ${testName(c.title, used)}() -> None:`, `    ${pyStr(c.title)}`, ...bodies[c.id].map((l) => (l === "" ? l : `    ${l}`)));
  void WORKSPACE_TITLES;
  return `${out.join("\n")}\n`;
}

/**
 * tests/test_workspace_scope.py: reads the generated routers (and the jobs file) as text and fails when a query on a
 * resource does not go through scoped(). The runtime tests prove the isolation operation by operation; this one
 * proves no route was written without it.
 */
export function renderPyScopeGuardTest(model: ApiModel): string {
  if (!hasWorkspaces(model)) throw new Error("renderPyScopeGuardTest: the model has no workspaces");
  const routers = model.resources.map((r) => `${moduleName(r)}.py`);
  const joins = model.resources.flatMap((r) => r.joins.map((j) => j.table));
  const used = new Set<string>();
  const out: string[] = [
    HEADER,
    ``,
    `A guard on the generated routers: the counterpart of the TypeScript app's test/workspace-scope.test.ts. It reads the`,
    `routers (and jobs.py) as text and fails when a statement on a resource's rows is written without scoped().`,
    `"""`,
    ``,
    `import re`,
    `from pathlib import Path`,
    ``,
    `SERVER = Path(__file__).resolve().parent.parent / "server"`,
    `ROUTERS = ${JSON.stringify(routers)}`,
    `#: The join tables of the many-to-many links: reached only through a row the route has loaded in the workspace.`,
    `JOINS: list[str] = ${JSON.stringify(joins)}`,
    ``,
    ``,
    `def statements(text: str) -> list[str]:`,
    `    """The arguments of each \`conn.execute(...)\` of a file: from its opening parenthesis to the one that closes it."""`,
    `    found: list[str] = []`,
    `    for start in re.finditer(r"conn\\.execute\\(", text):`,
    `        depth = 0`,
    `        for i in range(start.end() - 1, len(text)):`,
    `            depth += {"(": 1, ")": -1}.get(text[i], 0)`,
    `            if depth == 0:`,
    `                found.append(text[start.end() : i])`,
    `                break`,
    `    return found`,
    ``,
    ``,
    `def own_rows(name: str) -> list[str]:`,
    `    """A router's statements that are not on a join table."""`,
    `    text = (SERVER / "routers" / name).read_text(encoding="utf-8")`,
    `    return [s for s in statements(text) if not any(j in s for j in JOINS)]`,
    ...[
      ...pyTest(SCOPE_TITLES.everyQuery, [
        `for name in ROUTERS:`,
        `    text = (SERVER / "routers" / name).read_text(encoding="utf-8")`,
        `    inserts = sum("sa.insert(" in s for s in own_rows(name))`,
        `    assert inserts == text.count('values["workspace_id"] = ws'), f"{name}: an insert that does not set the workspace"`,
        `    for s in own_rows(name):`,
        `        if re.search(r"sa\\.(?:update|delete)\\(|\\.select_from\\(|sa\\.select\\(", s):`,
        `            assert "scoped(" in s or "scope_" in s, f"{name}: a query that is not scoped:\\n{s.strip()}"`,
      ], used),
      ...pyTest(SCOPE_TITLES.byId, [
        `for name in ROUTERS:`,
        `    text = " ".join(own_rows(name))`,
        `    assert not re.search(r"\\.where\\(\\s*[\\w.\\[\\]\\"]+\\s*==", text), f"{name}: a .where(column == ...) outside scoped()"`,
      ], used),
      ...pyTest(SCOPE_TITLES.jobs, [
        `jobs = SERVER / "jobs.py"`,
        `if not jobs.exists():`,
        `    return  # no jobs in this app`,
        `for s in statements(jobs.read_text(encoding="utf-8")):`,
        `    if "sa.select(" in s and "every_workspace(" not in s:`,
        `        assert "scoped(" in s, f"jobs.py: a row read that is not scoped:\\n{s.strip()}"`,
      ], used),
    ],
  ];
  return `${out.join("\n")}\n`;
}

/** One test with no fixtures: `def test_<title>() -> None:` with the title as its docstring. */
function pyTest(title: string, body: string[], used: Set<string>): string[] {
  return [``, ``, `def ${testName(title, used)}() -> None:`, `    ${pyStr(title)}`, ...body.map((l) => `    ${l}`)];
}

/** tests/test_audit.py. */
export function renderPyAuditTests(model: ApiModel): string {
  const audit = model.audit!;
  const auth = model.auth!;
  const reader = audit.readers[0]!;
  const W = hasWorkspaces(model);
  const resource = audit.resources[0]!;
  const WS = W ? pyStr("test-workspace") : "None";
  const R = pyStr(resource);
  const first = auth.roles[0] ? pyStr(auth.roles[0]) : "None";
  const notReaders = auth.roles.filter((r) => !audit.readers.includes(r));
  const login = (user: string, role: string, ws?: string): string => `sign_in(app.client, ${pyStr(user)}, ${role}${ws ? `, ${ws}` : ""})`;
  const ws = W ? pyStr("test-workspace") : undefined;
  const write = (actor: string, action: string, before: string, after: string): string => `        audit(conn, ${actor}, resource=${R}, action=${pyStr(action)}, before=${before}, after=${after})`;
  const used = new Set<string>();
  const bodies: Record<AuditCaseId, string[]> = {
    entry: [
      `with running() as app:`,
      `    who = Actor("u1", ${first}, ${WS})`,
      `    with app.db.transaction() as conn:`,
      write("who", "create", "None", "row(1)"),
      write("who", "update", "row(1)", `{**row(1), "name": "Renamed", "size": 1}`),
      write("who", "update", "row(1)", "row(1)"),
      write("who", "delete", "row(1)", "None"),
      `    rows = entries(app.db)`,
      `    assert [r["action"] for r in rows] == ["create", "update", "delete"], "an update that changed nothing is not an entry"`,
      `    assert rows[0]["actor_id"] == "u1"`,
      `    assert rows[0]["actor_role"] == who.role`,
      `    assert rows[0]["row_id"] == "row-1"`,
      `    assert rows[0]["resource"] == ${R}`,
      `    assert abs((datetime.datetime.now(datetime.UTC).replace(tzinfo=None) - rows[0]["at"].replace(tzinfo=None)).total_seconds()) < 60`,
      `    assert rows[0]["before"] is None`,
      `    assert rows[0]["after"] == row(1)`,
      `    assert rows[1]["changed"] == ["name"]`,
      `    assert rows[1]["before"] == {"name": "Row 1"}`,
      `    assert rows[1]["after"] == {"name": "Renamed"}`,
      `    assert rows[2]["before"] == row(1)`,
      `    assert rows[2]["after"] is None`,
      `    assert rows[0]["workspace_id"] == ${WS}`,
      `    with app.db.transaction() as conn:`,
      `        audit(conn, system_actor(${WS}), resource=${R}, action="tick", before=row(2), after={**row(2), "size": 3})`,
      `    assert next(r for r in entries(app.db) if r["action"] == "tick")["actor_id"] == "system"`,
      `    assert actor_of(None) == Actor(None, None, None)`,
    ],
    transaction: [
      `with running() as app:`,
      `    who = Actor("u1", None, None)`,
      `    with pytest.raises(RuntimeError, match="the rest of the change failed"), app.db.transaction() as conn:`,
      write("who", "create", "None", "row(1)"),
      `        raise RuntimeError("the rest of the change failed")`,
      `    assert entries(app.db) == []`,
      `    with app.db.transaction() as conn:`,
      write("who", "create", "None", "row(2)"),
      write("who", "update", "row(2)", `{**row(2), "size": 9}`),
      `    assert [r["action"] for r in entries(app.db)] == ["create", "update"], "two entries of one change keep their order"`,
    ],
    appendOnly: [
      `with running() as app:`,
      `    with app.db.transaction() as conn:`,
      `        audit(conn, Actor("u1", None, None), resource=${R}, action="create", before=None, after=row(1))`,
      `    for statement in ["UPDATE codegen_audit_log SET action = 'forged'", "DELETE FROM codegen_audit_log", "UPDATE codegen_audit_log SET actor_id = 'someone-else' WHERE true"]:`,
      `        with pytest.raises(sa.exc.DBAPIError, match="append-only"), app.db.transaction() as conn:`,
      `            conn.exec_driver_sql(statement)`,
      `    [entry] = entries(app.db)`,
      `    assert entry["action"] == "create"`,
      `    assert entry["actor_id"] == "u1"`,
    ],
    route: [
      `with running() as app:`,
      `    with app.db.transaction() as conn:`,
      `        audit(conn, Actor("u1", None, ${WS}), resource=${R}, action="create", before=None, after=row(1))`,
      `    reader = ${login("auditor", "READER", ws)}`,
      `    read = reader.call("GET", "/audit")`,
      `    assert read.status == 200, read.body`,
      `    assert read.body["total"] == 1`,
      `    assert read.body["items"][0]["action"] == "create"`,
      `    for method in ["POST", "PUT", "PATCH", "DELETE"]:`,
      `        for path in ["/audit", "/audit/" + read.body["items"][0]["id"]]:`,
      `            r = reader.call(method, path, None if method == "DELETE" else {"action": "forged"})`,
      `            assert r.status == 404, f"{method} {path}: there is no such route"`,
      `    assert send(app.client, "GET", "/audit").status == 401, "nobody signed in"`,
      `    other = NOT_READERS[0] if NOT_READERS else ""`,
      `    outsider = ${login("outsider", "other", ws)}`,
      `    assert outsider.call("GET", "/audit").status == 403, "a role that is not a reader"`,
      `    assert reader.call("GET", "/audit?limit=1000").status == 400, "the page size is bounded"`,
      `    assert reader.call("GET", "/audit?resource=a&resource=b").status == 400`,
      `    assert len(entries(app.db)) == 1, "reading the log wrote nothing"`,
    ],
    filters: [
      `with running() as app:`,
      `    a = Actor("alice", None, ${WS})`,
      `    b = Actor("bob", None, ${WS})`,
      `    with app.db.transaction() as conn:`,
      write("a", "create", "None", "row(1)"),
      write("b", "create", "None", "row(2)"),
      `        audit(conn, b, resource="Other", action="delete", before=row(3), after=None)`,
      `    reader = ${login("auditor", "READER", ws)}`,
      ``,
      `    def ids(query: str) -> list[str]:`,
      `        return [e["rowId"] for e in reader.call("GET", "/audit" + query).body["items"]]`,
      ``,
      `    assert ids("") == ["row-3", "row-2", "row-1"]`,
      `    assert ids("?resource=${resource}") == ["row-2", "row-1"]`,
      `    assert ids("?id=row-2") == ["row-2"]`,
      `    assert ids("?user=bob") == ["row-3", "row-2"]`,
      `    assert ids("?action=delete") == ["row-3"]`,
      `    assert ids("?user=bob&action=create") == ["row-2"]`,
      `    assert ids("?limit=1&offset=1") == ["row-2"]`,
      `    assert ids("?user=nobody") == []`,
    ],
    workspace: [
      `with running() as app:`,
      `    with app.db.transaction() as conn:`,
      `        audit(conn, Actor("u1", None, "test-workspace"), resource=${R}, action="create", before=None, after=row(1))`,
      `        audit(conn, Actor("u2", None, "other-workspace"), resource=${R}, action="create", before=None, after={**row(2), "workspaceId": "other-workspace"})`,
      `    one = sign_in(app.client, "auditor", READER, "test-workspace")`,
      `    two = sign_in(app.client, "auditor2", READER, "other-workspace")`,
      `    assert [e["rowId"] for e in one.call("GET", "/audit").body["items"]] == ["row-1"]`,
      `    assert [e["rowId"] for e in two.call("GET", "/audit").body["items"]] == ["row-2"]`,
      `    assert one.call("GET", "/audit?id=row-2").body["total"] == 0, "an entry of another workspace is not there, even asked for by id"`,
    ],
  };
  const out: string[] = [
    HEADER,
    ``,
    `The audit log's own rules: the counterpart of the TypeScript app's test/audit.test.ts, one test per test there, its`,
    `docstring that test's title. What each resource's writes leave in the log is tested in test_app.py.`,
    `"""`,
    ``,
    `import datetime`,
    ...startHelpers(auth.providers !== undefined, [`import pytest`, `import sqlalchemy as sa`, `from server.audit import Actor, actor_of, audit, system_actor`, `from server.tables.audit import audit_log as log`]),
    ``,
    `READER = ${pyStr(reader)}`,
    `NOT_READERS: list[str] = ${JSON.stringify(notReaders)}`,
    ``,
    ``,
    `def row(n: int) -> Row:`,
    `    """A row of the audited resource, as an entry holds it."""`,
    `    return {"id": f"row-{n}", "name": f"Row {n}", "size": n${W ? `, "workspaceId": "test-workspace"` : ""}}`,
    ``,
    ``,
    `def entries(db: Database) -> list[Row]:`,
    `    """Every entry, in the order they were written."""`,
    `    with db.transaction() as conn:`,
    `        return [dict(r._mapping) for r in conn.execute(sa.select(log).order_by(log.c["seq"]))]`,
  ];
  for (const c of auditCases(model)) out.push(...pyTest(c.title, bodies[c.id], used));
  void AUDIT_TITLES;
  return `${out.join("\n")}\n`;
}
