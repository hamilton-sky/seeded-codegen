// The per-resource workspace and audit tests of tests/test_app.py, the counterpart of src/backend/render-tests-workspaces.ts
// and render-tests-workspace-rules.ts: the cases src/model/workspace-cases.ts lists, under the same titles, written as Python.
// They use the helpers of that file (make_<module>, input_<module>, call, post, call_as, user_for) and the ones below.
import { hasWorkspaces, type ApiModel, type ModelResource } from "../../model/api-model";
import { csvColumnsOf, csvRuleOf, sampleTypeOf, userFor } from "../../model/files";
import { actionNames, workspaceResourceCases, type WorkspaceCase } from "../../model/workspace-cases";
import { moduleName, pyStr, tableVar } from "./names";
import { pyTest, step } from "./render-pytest-rules";

const tableRef = (r: ModelResource): string => `${moduleName(r)}_table.${tableVar(r)}`;

/** The workspace the second person is in. */
const ELSEWHERE = "other-workspace";

/** A Python dict of strings from a JSON object of strings. */
const dict = (o: Record<string, string>): string => JSON.stringify(o);

/** The helpers: a call as someone in another workspace, moving a row there as a database edit would, and reading the audit log. */
export function pyWorkspaceHelpers(model: ApiModel): string[] {
  const out: string[] = [];
  if (hasWorkspaces(model))
    out.push(
      ``,
      ``,
      `#: The workspace the second person is in: a row moved there is another workspace's.`,
      `ELSEWHERE = ${pyStr(ELSEWHERE)}`,
      ``,
      ``,
      `def call_elsewhere(client: TestClient, method: str, path: str, body: Row | None = None) -> Reply:`,
      `    """Calls as "u2" in ELSEWHERE, with the role the operation's rule names."""`,
      `    return call_as(client, {**user_for(method, path), "x-user-id": "u2", "x-workspace": ELSEWHERE}, method, path, body)`,
      ``,
      ``,
      `def move_away(client: TestClient, db: Database, table: sa.Table, row_id: str) -> None:`,
      `    """Moves a row into ELSEWHERE (the workspace exists once u2 has signed in to it)."""`,
      `    call_as(client, {"x-user-id": "u2", "x-workspace": ELSEWHERE}, "GET", "/api/workspaces")`,
      `    with db.transaction() as conn:`,
      `        conn.execute(sa.update(table).where(table.c["id"] == row_id).values({"workspace_id": ELSEWHERE}))`,
      ``,
      ``,
      `def ids_of(body: typing.Any) -> list[str]:`,
      `    """The ids a list answer holds (a page's items, or the array)."""`,
      `    items: list[Row] = body if isinstance(body, list) else body["items"]`,
      `    return [x["id"] for x in items]`,
      ``,
      ``,
      `def enc(value: object) -> str:`,
      `    """A value as JavaScript's String() writes it, percent-encoded for a query string."""`,
      `    if isinstance(value, bool):`,
      `        text = "true" if value else "false"`,
      `    elif isinstance(value, float) and value.is_integer():`,
      `        text = str(int(value))`,
      `    else:`,
      `        text = str(value)`,
      `    return quote(text, safe="")`,
    );
  if (model.resources.some((r) => r.csv) && hasWorkspaces(model))
    out.push(
      ``,
      ``,
      `def csv_lines(client: TestClient, user: dict[str, str], path: str) -> list[str]:`,
      `    """The lines of a CSV export, read as \`user\`."""`,
      `    r = client.get(path, headers=headers_of(client, user))`,
      `    assert r.status_code == 200, r.text`,
      `    return r.text.strip().splitlines()`,
    );
  if (model.audit)
    out.push(
      ``,
      ``,
      `def entries_of(client: TestClient, resource: str, row_id: str) -> list[Row]:`,
      `    """The audit entries of one row, newest first, read by someone the audit rule lets in."""`,
      `    reader = {"x-user-id": "auditor", "x-user-role": ${pyStr(model.audit.readers[0]!)}${hasWorkspaces(model) ? `, "x-workspace": "test-workspace"` : ""}}`,
      `    r = call_as(client, reader, "GET", "/audit?resource=" + resource + "&id=" + row_id)`,
      `    assert r.status == 200, r.body`,
      `    items: list[Row] = r.body["items"]`,
      `    return items`,
    );
  return out;
}

/** The names a model's workspace helpers need that test_app.py does not import otherwise. */
export const usesQuote = (model: ApiModel): boolean => hasWorkspaces(model);

/** `rows` of `r`: one in the open workspace, one moved to the other. `mine` only when the test reads it. */
const twoRows = (T: string, table: string, mine: boolean): string[] => [`theirs = make_${moduleName({ name: T })}(client)`, `move_away(client, db, ${table}, theirs["id"])`, `${mine ? "mine = " : ""}make_${moduleName({ name: T })}(client)`];

/** A query the open workspace must answer without `theirs`, and the other workspace with it. */
function seen(url: string): string[] {
  return [
    `here = call(client, "GET", ${url})`,
    `assert here.status == 200, here.body`,
    `assert theirs["id"] not in ids_of(here.body), "a row of another workspace is not found"`,
    `there = call_elsewhere(client, "GET", ${url})`,
    `assert theirs["id"] in ids_of(there.body), "and its own workspace finds it by the same query"`,
  ];
}

function isolationLines(c: WorkspaceCase, r: ModelResource, model: ApiModel): string[] {
  const T = r.name;
  const m = moduleName(r);
  const path = `/${r.path}`;
  const table = tableRef(r);
  const ops = new Set(r.operations);
  const at = (v: string): string => `${pyStr(`${path}/`)} + ${v}["id"]`;
  const find = (name: string): ModelResource => model.resources.find((x) => x.name === name)!;
  switch (c.id) {
    case "isolateRow": {
      const lines = [`row = make_${m}(client)`, `move_away(client, db, ${table}, row["id"])`];
      if (ops.has("get")) lines.push(`before = call_elsewhere(client, "GET", ${at("row")})`, `assert before.status == 200, before.body`, `assert call(client, "GET", ${at("row")}).status == 404`);
      if (ops.has("update")) lines.push(`assert call(client, "PATCH", ${at("row")}, input_${m}(client)).status == 404`, `assert call(client, "PUT", ${at("row")}, input_${m}(client)).status == 404`);
      if (ops.has("delete")) lines.push(`assert call(client, "DELETE", ${at("row")}).status == 404`);
      for (const name of actionNames(r)) lines.push(`assert call(client, "POST", ${at("row")} + ${pyStr(`/${name}`)}, {}).status == 404, ${pyStr(name)}`);
      lines.push(`with db.transaction() as conn:`, `    left = conn.execute(sa.select(${table}.c["id"], ${table}.c["workspace_id"]).where(${table}.c["id"] == row["id"])).all()`, `assert len(left) == 1`, `assert left[0][1] == ELSEWHERE`);
      if (ops.has("get")) lines.push(`assert call_elsewhere(client, "GET", ${at("row")}).body == before.body, "nothing a person in another workspace did changed the row"`);
      return lines;
    }
    case "isolateList":
      return [
        `theirs = make_${m}(client)`,
        `move_away(client, db, ${table}, theirs["id"])`,
        `mine = make_${m}(client)`,
        `here = ids_of(call(client, "GET", ${pyStr(path)}).body)`,
        `assert mine["id"] in here`,
        `assert theirs["id"] not in here`,
        `there = ids_of(call_elsewhere(client, "GET", ${pyStr(path)}).body)`,
        `assert theirs["id"] in there`,
        `assert mine["id"] not in there`,
      ];
    case "isolateFilter":
      return [
        `theirs = make_${m}(client)`,
        `move_away(client, db, ${table}, theirs["id"])`,
        `mine = make_${m}(client)`,
        `for row in [mine, theirs]:`,
        `    r = call(client, "GET", ${pyStr(`${path}?${c.field}=`)} + enc(row[${pyStr(c.field)}]))`,
        `    assert r.status == 200, r.body`,
        `    assert theirs["id"] not in ids_of(r.body)`,
      ];
    case "isolateRef": {
      const f = c.field;
      const p = c.parent;
      return [
        `parent = make_${moduleName(p)}(client)`,
        `move_away(client, db, ${tableRef(p)}, parent["id"])`,
        `b = input_${m}(client)`,
        `b[${pyStr(f.name)}] = parent["id"]`,
        `made = call(client, "POST", ${pyStr(path)}, b)`,
        `assert made.status == 400, made.body`,
        ...(c.onUpdate ? [`row = make_${m}(client)`, `moved = call(client, "PATCH", ${at("row")}, {${pyStr(f.name)}: parent["id"]})`, `assert moved.status == 400, moved.body`] : []),
      ];
    }
    case "isolateAggregate": {
      const a = c.aggregate;
      const child = c.child;
      return [
        `parent = make_${m}(client)`,
        `empty = call(client, "GET", ${at("parent")}).body`,
        `b = input_${moduleName(child)}(client)`,
        `b[${pyStr(a.ref)}] = parent["id"]`,
        `made = call(client, "POST", ${pyStr(`/${child.path}`)}, b)`,
        `assert made.status == 201, made.body`,
        `move_away(client, db, ${tableRef(child)}, made.body["id"])`,
        `now = call(client, "GET", ${at("parent")}).body`,
        `assert now[${pyStr(a.name)}] == empty[${pyStr(a.name)}]`,
      ];
    }
    case "isolateUnique":
      return [
        `b = input_${m}(client)`,
        `first = post(client, ${pyStr(path)}, b)`,
        `move_away(client, db, ${table}, first["id"])`,
        `again = call(client, "POST", ${pyStr(path)}, b)`,
        `assert again.status == 201, again.body`,
        `assert call(client, "POST", ${pyStr(path)}, b).status == 409`,
      ];
    default:
      return featureLines(c, r, model, find);
  }
}

/** The lines of one Phase 2 feature's test at the workspace boundary (a case of src/model/workspace-cases.ts). */
function featureLines(c: WorkspaceCase, r: ModelResource, model: ApiModel, find: (name: string) => ModelResource): string[] {
  const T = r.name;
  const m = moduleName(r);
  const path = `/${r.path}`;
  const table = tableRef(r);
  const at = (v: string): string => `${pyStr(`${path}/`)} + ${v}["id"]`;
  const importPath = pyStr(`${path}/import`);
  void find;
  switch (c.id) {
    case "search":
      return [...twoRows(T, table, false), `for field in ${JSON.stringify(r.searchFields)}:`, ...seen(`${pyStr(`${path}?q=`)} + enc(theirs[field])`).map((l) => `    ${l}`)];
    case "filter": {
      const f = c.filter;
      const v = `enc(theirs[${pyStr(f.field)}])`;
      const url =
        f.match === "range" ? `${pyStr(`${path}?${f.field}Min=`)} + ${v} + ${pyStr(`&${f.field}Max=`)} + ${v}` : f.match === "contains" ? `${pyStr(`${path}?${f.field}Contains=`)} + ${v}` : `${pyStr(`${path}?${f.field}=`)} + ${v}`;
      return [...twoRows(T, table, false), ...seen(url)];
    }
    case "sort":
      return [
        ...twoRows(T, table, true),
        `for sort in ${JSON.stringify(r.sortFields.flatMap((n) => [n, `-${n}`]))}:`,
        `    r = call(client, "GET", ${pyStr(`${path}?sort=`)} + sort)`,
        `    assert r.status == 200, r.body`,
        `    assert theirs["id"] not in ids_of(r.body), sort`,
        `    assert mine["id"] in ids_of(r.body), sort`,
      ];
    case "csvExport": {
      const user = dict(userFor(model, csvRuleOf(r, "export")));
      return [
        ...twoRows(T, table, true),
        `user: dict[str, str] = ${user}`,
        `here = csv_lines(client, user, ${pyStr(`${path}.csv`)})`,
        `assert any(line.startswith(mine["id"] + ",") for line in here)`,
        `assert not any(line.startswith(theirs["id"] + ",") for line in here), "a row of another workspace is not exported"`,
        `there = csv_lines(client, {**user, "x-user-id": "u2", "x-workspace": ELSEWHERE}, ${pyStr(`${path}.csv`)})`,
        `assert any(line.startswith(theirs["id"] + ",") for line in there) and not any(line.startswith(mine["id"] + ",") for line in there)`,
      ];
    }
    case "csvImport": {
      const user = dict(userFor(model, csvRuleOf(r, "import")));
      const names = csvColumnsOf(r, model).filter((x) => x.import).map((x) => x.name);
      return [
        `user: dict[str, str] = ${user}`,
        `text = csv_text(${JSON.stringify(names)}, [input_${m}(client)])`,
        `done = send_csv(client, ${importPath}, text, user=user)`,
        `assert done.status == 201, done.body`,
        `with db.transaction() as conn:`,
        `    rows = conn.execute(sa.select(${table}.c["id"], ${table}.c["workspace_id"])).all()`,
        `assert len(rows) == 1`,
        `assert rows[0][1] == "test-workspace"`,
        `assert rows[0][0] not in ids_of(call_elsewhere(client, "GET", ${pyStr(path)}).body), "the other workspace does not see it"`,
      ];
    }
    case "csvImportRef": {
      const user = dict(userFor(model, csvRuleOf(r, "import")));
      const names = csvColumnsOf(r, model).filter((x) => x.import).map((x) => x.name);
      return [
        `user: dict[str, str] = ${user}`,
        `parent = make_${moduleName(c.parent)}(client)`,
        `move_away(client, db, ${tableRef(c.parent)}, parent["id"])`,
        `body = input_${m}(client)`,
        `body[${pyStr(c.field.name)}] = parent["id"]`,
        `r = send_csv(client, ${importPath}, csv_text(${JSON.stringify(names)}, [body]), user=user)`,
        `assert r.status == 400, r.body`,
        `with db.transaction() as conn:`,
        `    assert conn.execute(sa.select(${table})).all() == [], "nothing was imported"`,
      ];
    }
    case "csvImportAudit": {
      const user = dict(userFor(model, csvRuleOf(r, "import")));
      const names = csvColumnsOf(r, model).filter((x) => x.import).map((x) => x.name);
      return [
        `user: dict[str, str] = ${user}`,
        `text = csv_text(${JSON.stringify(names)}, [input_${m}(client), input_${m}(client)])`,
        `assert send_csv(client, ${importPath}, text, user=user).status == 201`,
        `with db.transaction() as conn:`,
        `    ids = list(conn.execute(sa.select(${table}.c["id"])).scalars())`,
        `assert len(ids) == 2`,
        `for row_id in ids:`,
        `    log = entries_of(client, ${pyStr(T)}, row_id)`,
        `    assert len(log) == 1`,
        `    assert log[0]["action"] == "create"`,
        `    assert log[0]["workspaceId"] == "test-workspace"`,
      ];
    }
    case "linkRefused": {
      const target = c.target;
      const F = c.join.field;
      const tm = moduleName(target);
      return [
        `theirs = make_${tm}(client)`,
        `move_away(client, db, ${tableRef(target)}, theirs["id"])`,
        `created = call(client, "POST", ${pyStr(path)}, {**input_${m}(client), ${pyStr(F)}: [theirs["id"]]})`,
        `assert created.status == 400, created.body`,
        `assert created.body.get("field") == ${pyStr(F)}`,
        `row = make_${m}(client)`,
        `mine = make_${tm}(client)`,
        `assert call(client, "PATCH", ${at("row")}, {${pyStr(F)}: [mine["id"], theirs["id"]]}).status == 400`,
        `assert call(client, "GET", ${at("row")}).body[${pyStr(F)}] == [], "nothing was linked"`,
      ];
    }
    case "linkListed": {
      const target = c.target;
      const F = c.join.field;
      const tm = moduleName(target);
      const nested = `${at("row")} + ${pyStr(`/${target.path}`)}`;
      return [
        `row = make_${m}(client)`,
        `mine = make_${tm}(client)`,
        `theirs = make_${tm}(client)`,
        `assert call(client, "PATCH", ${at("row")}, {${pyStr(F)}: [mine["id"], theirs["id"]]}).status == 200`,
        `move_away(client, db, ${tableRef(target)}, theirs["id"])`,
        `listed = call(client, "GET", ${nested})`,
        `assert listed.status == 200, listed.body`,
        `assert ids_of(listed.body) == [mine["id"]], "a linked row that is now in another workspace is not listed"`,
        `move_away(client, db, ${table}, row["id"])`,
        `assert call(client, "GET", ${nested}).status == 404`,
      ];
    }
    case "linkAudit": {
      const target = c.target;
      const F = c.join.field;
      const tm = moduleName(target);
      return [
        `row = make_${m}(client)`,
        `a = make_${tm}(client)`,
        `b = make_${tm}(client)`,
        `assert call(client, "PATCH", ${at("row")}, {${pyStr(F)}: [b["id"], a["id"]]}).status == 200`,
        `assert call(client, "PATCH", ${at("row")}, {${pyStr(F)}: [a["id"]]}).status == 200`,
        `log = [e for e in entries_of(client, ${pyStr(T)}, row["id"]) if ${pyStr(F)} in e["changed"]]`,
        `assert len(log) == 2`,
        `assert log[0]["before"][${pyStr(F)}] == sorted([a["id"], b["id"]])`,
        `assert log[0]["after"][${pyStr(F)}] == [a["id"]]`,
        `assert log[1]["after"][${pyStr(F)}] == sorted([a["id"], b["id"]])`,
      ];
    }
    case "file": {
      const f = c.field;
      const type = pyStr(sampleTypeOf(f));
      return [
        `other = {**FILE_USER, "x-user-id": "u2", "x-workspace": ELSEWHERE}`,
        `ext, data = SAMPLE_FILES.get(${type}, ("bin", b"sample"))`,
        `up = upload(client, data, "sample." + ext, ${type}, other)`,
        `assert up.status == 201, up.body`,
        `file_id = up.body["id"]`,
        `assert client.get("/files/" + file_id, headers=headers_of(client, other)).status_code == 200, "its own workspace reads it"`,
        `assert client.get("/files/" + file_id, headers=headers_of(client, FILE_USER)).status_code == 404, "another workspace does not"`,
        `assert client.get("/files/" + file_id + "/info", headers=headers_of(client, FILE_USER)).status_code == 404`,
        `b = input_${m}(client)`,
        `b[${pyStr(f.name)}] = file_id`,
        `r = call(client, "POST", ${pyStr(path)}, b)`,
        `assert r.status == 400, r.body`,
        `assert r.body["field"] == ${pyStr(f.name)}`,
        `b[${pyStr(f.name)}] = sample_file(client, ${type})`,
        `assert call(client, "POST", ${pyStr(path)}, b).status == 201, "a file of this workspace is fine"`,
      ];
    }
    case "number": {
      const field = pyStr(c.field.name);
      return [
        `first = post(client, ${pyStr(path)}, input_${m}(client))`,
        `second = post(client, ${pyStr(path)}, input_${m}(client))`,
        `there = call_elsewhere(client, "POST", ${pyStr(path)}, input_${m}(client))`,
        `assert there.status == 201, there.body`,
        `assert there.body[${field}] == first[${field}], "the other workspace starts again at the first number"`,
        `assert second[${field}] != first[${field}]`,
      ];
    }
    case "rule": {
      const lines = [`rows: Row = {}`];
      for (const s of c.scenario.steps.slice(0, c.index)) lines.push(...step(model, s));
      for (const a of c.away) lines.push(`move_away(client, db, ${table}, rows[${pyStr(a)}]["id"])`);
      const refused = c.scenario.steps[c.index] as Extract<(typeof c.scenario.steps)[number], { kind: "create" }>;
      lines.push(...step(model, { ...refused, expect: { status: 201 } }));
      return lines;
    }
    case "archive":
      return [
        `mine = make_${m}(client)`,
        `theirs = make_${m}(client)`,
        `assert call(client, "POST", ${at("theirs")} + "/archive").status == 200`,
        `assert call(client, "POST", ${at("mine")} + "/archive").status == 200`,
        `move_away(client, db, ${table}, theirs["id"])`,
        `assert call(client, "POST", ${at("theirs")} + "/restore").status == 404`,
        `assert call(client, "POST", ${at("theirs")} + "/archive").status == 404`,
        `for query in ["archived=true", "archived=all"]:`,
        `    ids = ids_of(call(client, "GET", ${pyStr(`${path}?`)} + query).body)`,
        `    assert mine["id"] in ids and theirs["id"] not in ids, query`,
        `assert theirs["id"] in ids_of(call_elsewhere(client, "GET", ${pyStr(`${path}?archived=true`)}).body), "its own workspace still has it archived"`,
      ];
    case "archiveAudit":
      return [
        `row = make_${m}(client)`,
        `assert call(client, "POST", ${at("row")} + "/archive").status == 200`,
        `assert call(client, "POST", ${at("row")} + "/restore").status == 200`,
        `log = entries_of(client, ${pyStr(T)}, row["id"])`,
        `assert [e["action"] for e in log] == ["restore", "archive", "create"]`,
        `assert "archivedAt" in log[1]["changed"]`,
        `assert (log[0]["after"] or {}).get("archivedAt") is None`,
      ];
    default:
      throw new Error(`workspace tests: no variant for ${c.id}`);
  }
}

function auditLines(c: WorkspaceCase, r: ModelResource, model: ApiModel): string[] {
  const T = pyStr(r.name);
  const m = moduleName(r);
  const path = `/${r.path}`;
  const at = (v: string): string => `${pyStr(`${path}/`)} + ${v}["id"]`;
  switch (c.id) {
    case "auditCreate":
      return [
        `row = make_${m}(client)`,
        `log = entries_of(client, ${T}, row["id"])`,
        `assert len(log) == 1`,
        `assert log[0]["action"] == "create"`,
        `assert log[0]["actorId"] == "u1"`,
        `assert log[0]["workspaceId"] == ${hasWorkspaces(model) ? '"test-workspace"' : "None"}`,
        `assert log[0]["before"] is None`,
        `assert log[0]["after"]["id"] == row["id"]`,
      ];
    case "auditUpdate":
      return [
        `row = make_${m}(client)`,
        `body = input_${m}(client)`,
        ...r.allFields.filter((x) => x.immutable || x.isRef).map((x) => `del body[${pyStr(x.name)}]`),
        `r = call(client, "PATCH", ${at("row")}, body)`,
        `assert r.status == 200, r.body`,
        `log = entries_of(client, ${T}, row["id"])`,
        `assert log[0]["action"] == "update"`,
        `assert log[0]["actorId"] == "u1"`,
        `assert len(log[0]["changed"]) > 0`,
        `assert sorted((log[0]["before"] or {}).keys()) == sorted(log[0]["changed"])`,
        `assert sorted((log[0]["after"] or {}).keys()) == sorted(log[0]["changed"])`,
        `for k in log[0]["changed"]:`,
        `    assert log[0]["after"][k] == r.body.get(k), k`,
      ];
    case "auditDelete":
      return [
        `row = make_${m}(client)`,
        `assert call(client, "DELETE", ${at("row")}).status == 204`,
        `log = entries_of(client, ${T}, row["id"])`,
        `assert [e["action"] for e in log] == ["delete", "create"]`,
        `assert log[0]["before"]["id"] == row["id"]`,
        `assert log[0]["after"] is None`,
      ];
    case "auditTransition": {
      const t = c.transition;
      return [
        `row = make_${m}(client)`,
        `r = call(client, "POST", ${at("row")} + ${pyStr(`/${t.name}`)})`,
        `assert r.status in (200, 201), r.body`,
        `log = entries_of(client, ${T}, row["id"])`,
        `assert log[0]["action"] == ${pyStr(t.name)}`,
        `assert ${pyStr(r.sm!.field)} in log[0]["changed"]`,
        `assert log[0]["before"][${pyStr(r.sm!.field)}] == ${pyStr(r.sm!.initial)}`,
      ];
    }
    default:
      throw new Error(`audit tests: no variant for ${c.id}`);
  }
}

/** The per-resource tests of an app with workspaces or an audit log, from the cases src/model/workspace-cases.ts lists. */
export function pyWorkspaceResourceTests(model: ApiModel, used: Set<string>): string[] {
  return model.resources.flatMap((r) =>
    workspaceResourceCases(r, model).flatMap((c) => pyTest(c.title, ["client", "db"], c.id.startsWith("audit") ? auditLines(c, r, model) : isolationLines(c, r, model), used)),
  );
}
