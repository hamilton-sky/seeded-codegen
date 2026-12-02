import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel, type ApiModel } from "../../http/generate";
import { validateHouseSpec, type ApiSpec } from "../../http/spec";
import { renderApp, renderRouter } from "./render-fastapi";

const repo = join(__dirname, "..", "..", "..");

function load(path: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(repo, path), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), [], `${path} is valid`);
  return buildApiModel(spec);
}

const kitchen = (): ApiModel => load("src/fixtures/python-kitchen.spec.json");

function router(m: ApiModel, name: string): string {
  const r = m.resources.find((x) => x.name === name);
  assert.ok(r, name);
  return renderRouter(r, m);
}

/** The routes a router declares, as "METHOD path", sorted; a GET route answers HEAD too. */
function routes(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/@routes\.(post|put|patch|delete)\("([^"]*)"\)/g)) out.push(`${m[1]!.toUpperCase()} ${m[2]}`);
  for (const m of text.matchAll(/@routes\.api_route\("([^"]*)", methods=\["GET", "HEAD"\]\)/g)) out.push(`GET ${m[1]}`);
  return out.sort();
}

test("each resource has the routes of its declared operations, and only those", () => {
  const m = kitchen();
  assert.deepEqual(routes(router(m, "Team")), [
    "DELETE /teams/{id}", "GET /teams", "GET /teams/{id}", "GET /teams/{id}/classes", "GET /teams/{id}/players", "PATCH /teams/{id}", "POST /teams", "PUT /teams/{id}",
  ]);
  assert.deepEqual(routes(router(m, "Player")), [
    "DELETE /players/{id}", "GET /players", "GET /players/{id}", "PATCH /players/{id}", "POST /players", "POST /players/{id}/score", "PUT /players/{id}",
  ]);
  assert.deepEqual(routes(router(m, "HeadCoach")), ["DELETE /head-coaches/{id}", "GET /head-coaches", "GET /head-coaches/{id}", "POST /head-coaches"]);
  assert.deepEqual(routes(router(m, "Class")), ["DELETE /classes/{id}", "GET /classes", "GET /classes/{id}", "PATCH /classes/{id}", "POST /classes"]);
  const todos = load("examples/http/todos.spec.json");
  assert.deepEqual(routes(router(todos, "Todo")), ["DELETE /todos/{id}", "GET /todos", "GET /todos/{id}", "POST /todos", "PUT /todos/{id}"]);
});

test("handlers are sync defs, each one's database work inside db.transaction()", () => {
  const text = router(kitchen(), "Player");
  assert.doesNotMatch(text, /async def/);
  assert.ok((text.match(/with db\.transaction\(\) as conn:/g) ?? []).length >= 7);
  assert.match(text, /^def router\(db: Database\) -> APIRouter:$/m);
});

test("an unknown id is the resource's 404 on every route that takes one; the id is read as Express decodes it", () => {
  const text = router(kitchen(), "Player");
  assert.ok(text.includes(`found(conn.execute(sa.select(player_table.players).where(player_table.players.c["id"] == row_id)).first(), "Player")`));
  assert.equal((text.match(/row_id = path_id\(request, "Player"\)/g) ?? []).length, 5, "GET, PUT, PATCH, DELETE and the counter");
});

test("refs are checked before a write: the 400 names the field and the parent's path", () => {
  const text = router(kitchen(), "Player");
  assert.ok(text.includes(`raise HttpError(400, "teamId does not match an existing row in teams")`));
  const create = text.slice(text.indexOf("def create_row("), text.indexOf("def list_rows("));
  assert.ok(create.indexOf("check_refs(conn, values)") < create.indexOf("sa.insert("), "before the insert");
  assert.ok(create.indexOf("validate(player_model.CreatePlayer, request)") < create.indexOf("check_refs("), "after the body is valid");
});

test("PUT clears the optional fields left out, keeping an immutable one; PATCH changes only what it is sent", () => {
  const team = router(kitchen(), "Team");
  const put = team.slice(team.indexOf("def replace_row("), team.indexOf("def update_row("));
  assert.ok(put.includes(`values: dict[str, typing.Any] = {"founded": None, "budget": None, **sent}`));
  assert.ok(put.indexOf("current = load(conn, row_id)") < put.indexOf("validate("), "an unknown id is 404 before the body is checked");
  const patch = team.slice(team.indexOf("def update_row("), team.indexOf("def delete_row("));
  assert.ok(patch.includes("validate(team_model.UpdateTeam, request).model_dump(by_alias=True, exclude_unset=True)"));
  assert.ok(patch.includes("            if not values:\n                return JSONResponse(answer(current))"));
});

test("restrict children are checked before a delete (409); DELETE answers 204 with no body", () => {
  const team = router(kitchen(), "Team");
  const del = team.slice(team.indexOf("def delete_row("));
  assert.ok(del.includes(`raise HttpError(409, "the row still has head-coaches; delete them first")`));
  assert.ok(del.includes(`raise HttpError(409, "the row still has classes; delete them first")`));
  assert.ok(!del.includes("the row still has players"), "a cascade child is not a guard");
  assert.ok(del.indexOf("the row still has") < del.indexOf("sa.delete("));
  assert.ok(del.includes("return Response(status_code=204)"));
});

test("a nestedList ref lists the parent's children in creation order, after the parent's 404", () => {
  const team = router(kitchen(), "Team");
  const nested = team.slice(team.indexOf("def nested_player("));
  assert.ok(nested.includes("load(conn, row_id)"));
  assert.ok(nested.includes(`.where(player_table.players.c["team_id"] == row_id).order_by(player_table.players.c["created_at"].asc(), player_table.players.c["id"].asc())`));
});

test("a counter is one conditional UPDATE within the TypeScript bounds, 409 naming the bound otherwise", () => {
  const text = router(kitchen(), "Player");
  const counter = text.slice(text.indexOf("def counter_score("));
  assert.ok(counter.includes(`delta = integer_input(request, "by")`));
  assert.ok(counter.includes(`nxt.between(0, 50)`));
  assert.ok(counter.includes(`.values({"goals": nxt})`));
  assert.ok(counter.includes(`raise HttpError(409, "goals cannot go below 0" if delta < 0 else "goals cannot go above 50")`));
  const inventory = load("examples/http/inventory.spec.json");
  const item = router(inventory, "Item");
  assert.match(item, /nxt\.between\(0, 2147483647\)/, "a counter with no ceiling and no max is bounded to 32 bits");
});

test("lists: creation order, the sort field first (lower case when caseInsensitive), filters, paging", () => {
  const m = kitchen();
  const players = router(m, "Player");
  assert.ok(players.includes(`.order_by(sa.func.lower(player_table.players.c["name"]).asc().nulls_last(), player_table.players.c["created_at"].asc(), player_table.players.c["id"].asc())`));
  assert.ok(players.includes(`filter_where(request.query_params, {"active": (player_table.players.c["active"], "boolean"), "rating": (player_table.players.c["rating"], "number"), "goals": (player_table.players.c["goals"], "integer"), "teamId": (player_table.players.c["team_id"], "string")})`));
  const classes = router(m, "Class");
  assert.ok(classes.includes(`page_params(request.query_params, 2, 20)`));
  assert.ok(classes.includes(`return JSONResponse({"items": items, "total": conn.execute(count).scalar_one()})`));
  const coaches = router(m, "HeadCoach");
  assert.ok(coaches.includes(`.order_by(head_coach_table.head_coaches.c["created_at"].asc(), head_coach_table.head_coaches.c["id"].asc())`));
});

test("create_app: no docs routes, the body reader and error handlers, every router", () => {
  const app = renderApp(kitchen());
  assert.ok(app.includes("app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, redirect_slashes=False)"));
  assert.ok(app.includes("install(app, metadata)"));
  for (const r of ["team", "player", "head_coach", "class_"]) assert.ok(app.includes(`app.include_router(${r}_router.router(db))`), r);
});

test("rendering is deterministic", () => {
  assert.equal(router(kitchen(), "Team"), router(kitchen(), "Team"));
  assert.equal(renderApp(kitchen()), renderApp(kitchen()));
});

// ── Hooks and actions (ticket 03) ───────────────────────────────────────────────────────────────────────

/** sha256 of every router and server/app.py of a spec, as ticket 02 left them: a spec without hooks or actions. */
const BEFORE_HOOKS: Record<string, string> = {
  "src/fixtures/python-kitchen.spec.json": "4a26fda69fd0a95f7b3418c1e1aea4a6ce4f095736f04bc14d6f6471e311a99c",
  "examples/http/blog.spec.json": "2d9e21c5a91501a372d04fddd13a7a3104f2cae68bf4de22e2d165386c0c7850",
  "examples/http/books.spec.json": "05bb16d0fd67fc43891b6b7e2eecd4047ff08fd6c10e5880299026ab771e82bf",
  "examples/http/contacts.spec.json": "cff35ada9de8a5c8967aa627ae2dbac32cec7671d5207414e37440f6cd8c14d2",
  "examples/http/inventory.spec.json": "a555f40fd31f68dde79b59fe5a9587855986753066f562619c165314533b9333",
  "examples/http/todos.spec.json": "399fd3ae32e55276dbdee5c3589809f546f1210e4b6f430081914cca91cba24e",
};

test("a resource without hooks or actions renders exactly as before hooks existed", () => {
  for (const [path, want] of Object.entries(BEFORE_HOOKS)) {
    const m = load(path);
    const h = createHash("sha256");
    for (const r of m.resources) h.update(renderRouter(r, m));
    h.update(renderApp(m));
    assert.equal(h.digest("hex"), want, path);
    for (const r of m.resources) assert.ok(!renderRouter(r, m).includes("_custom"), `${path} ${r.name}: no custom module`);
  }
});

const hooked = (): ApiModel => load("src/fixtures/hooks.spec.json");

/** One handler's text: from its `def` to the next decorator or registration. */
function handlerText(text: string, name: string): string {
  const start = text.indexOf(`    def ${name}(`);
  assert.ok(start >= 0, `def ${name} is rendered`);
  const rest = text.slice(start);
  const end = rest.slice(1).search(/\n\n {4}[@r]/);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

test("a resource with hooks or actions imports its custom module and the runtime's hooks", () => {
  const text = router(hooked(), "Item");
  assert.match(text, /^from server import item_custom$/m);
  assert.match(text, /^from server\.hooks import CounterChange, HookContext, InputChange, action_route$/m);
  const booking = router(load("targets/booking/spec.json"), "Booking");
  assert.match(booking, /^from server\.hooks import HookContext, action_route$/m, "only what it uses");
  const room = router(load("targets/booking/spec.json"), "Room");
  assert.ok(!room.includes("_custom") && !room.includes("server.hooks"), "a resource without them in the same spec has none");
});

test("POST: before_create may replace the input, then refs are checked, the insert runs, after_create sees the stored row; all in one transaction", () => {
  const create = handlerText(router(hooked(), "Item"), "create_row");
  const order = [
    "body = validate(item_model.CreateItem, request)",
    "with db.transaction() as conn:",
    "ctx = HookContext(db=conn)",
    "body = item_custom.before_create(body, ctx)",
    "values = body.model_dump(by_alias=True, exclude_unset=True)",
    "sa.insert(item_table.items)",
    "item_custom.after_create(item_model.Item.model_validate(row._mapping), ctx)",
    "return JSONResponse(answer(row), status_code=201)",
  ];
  let at = -1;
  for (const s of order) {
    const i = create.indexOf(s);
    assert.ok(i > at, `${s} comes next in:\n${create}`);
    at = i;
  }
  const lineCreate = handlerText(router(load("targets/orders/spec.json"), "OrderLine"), "create_row");
  assert.ok(lineCreate.indexOf("order_line_custom.before_create(") < lineCreate.indexOf("check_refs(conn, values)"), "the hook runs before the refs are checked");
  assert.ok(!lineCreate.includes("after_create"), "an undeclared hook is not called");
});

test("PUT and PATCH: before_update with the change before the write, after_update with the stored row and the row before", () => {
  const text = router(hooked(), "Item");
  for (const [name, op, model] of [["replace_row", "replace", "ReplaceItem"], ["update_row", "update", "UpdateItem"]] as const) {
    const h = handlerText(text, name);
    assert.ok(h.includes(`validate(item_model.${model}, request)`), name);
    assert.ok(h.includes(`item_custom.before_update(item_model.Item.model_validate(current._mapping), InputChange(op="${op}", input=body), ctx)`), `${name}:\n${h}`);
    assert.ok(h.indexOf("item_custom.before_update(") < h.indexOf("sa.update("), `${name}: before the write`);
    assert.ok(h.includes("item_custom.after_update(item_model.Item.model_validate(row._mapping), item_model.Item.model_validate(current._mapping), ctx)"), name);
    assert.ok(h.indexOf("sa.update(") < h.indexOf("item_custom.after_update("), `${name}: after the write`);
  }
  const patch = handlerText(text, "update_row");
  assert.ok(patch.indexOf("if not values:") < patch.indexOf("item_custom.after_update("), "an empty change answers the row without after_update, as the TypeScript router");
});

test("a counter: before_update with a CounterChange before the write, after_update after it", () => {
  const h = handlerText(router(hooked(), "Item"), "counter_adjust");
  assert.ok(h.includes(`item_custom.before_update(item_model.Item.model_validate(current._mapping), CounterChange(action="adjust", delta=int(delta)), ctx)`), h);
  assert.ok(h.indexOf("delta = integer_input(") < h.indexOf("item_custom.before_update("));
  assert.ok(h.indexOf("item_custom.before_update(") < h.indexOf("sa.update("));
  assert.ok(h.indexOf("raise HttpError(409") < h.indexOf("item_custom.after_update("), "after_update only once the write happened");
});

test("DELETE loads the row first only with before_delete, which runs after the restrict guards and before the delete", () => {
  const lines = handlerText(router(load("targets/orders/spec.json"), "OrderLine"), "delete_row");
  assert.ok(lines.includes("current = load(conn, row_id)"));
  assert.ok(lines.indexOf("current = load(") < lines.indexOf("order_line_custom.before_delete("));
  assert.ok(lines.includes("order_line_custom.before_delete(order_line_model.OrderLine.model_validate(current._mapping), HookContext(db=conn))"), lines);
  assert.ok(lines.indexOf("order_line_custom.before_delete(") < lines.indexOf("sa.delete("));
  const tasks = handlerText(router(load("targets/projects/spec.json"), "Task"), "delete_row");
  assert.ok(!tasks.includes("current = load("), "without before_delete the delete is as before");
  const projects = handlerText(router(load("targets/projects/spec.json"), "Project"), "delete_row");
  assert.ok(projects.indexOf("the row still has tasks") >= 0 && !projects.includes("before_delete"));
});

test("one POST /<path>/{id}/<action> per action, through the runtime's action_route with the resource's loader", () => {
  const orders = router(load("targets/orders/spec.json"), "Order");
  assert.ok(orders.includes(`    routes.add_api_route("/orders/{id}/place", action_route(db, "Order", load, order_model.Order, order_custom.place), methods=["POST"])`), orders);
  assert.ok(orders.includes(`    routes.add_api_route("/orders/{id}/cancel", action_route(db, "Order", load, order_model.Order, order_custom.cancel), methods=["POST"])`));
  assert.match(orders, /^ {4}def load\(conn: sa\.Connection, row_id: str\) -> sa\.Row\[typing\.Any\]:$/m, "the loader exists for the actions");
  const m = buildApiModel({ resources: [{ name: "Book", path: "books", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [], actions: [{ name: "mark-done" }, { name: "pass" }] }] } as unknown as ApiSpec);
  const books = router(m, "Book");
  assert.ok(books.includes(`"/books/{id}/mark-done", action_route(db, "Book", load, book_model.Book, book_custom.mark_done)`));
  assert.ok(books.includes(`"/books/{id}/pass", action_route(db, "Book", load, book_model.Book, book_custom.pass_)`), "a keyword action's function takes a trailing _; its route does not");
});

test("rendering a spec with hooks is deterministic", () => {
  const m = hooked();
  assert.equal(router(m, "Item"), router(m, "Item"));
});
