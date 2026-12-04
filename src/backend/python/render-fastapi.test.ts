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
  assert.ok(text.includes(`raise HttpError(400, "There is no team with that id", "teamId")`));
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
  assert.ok(del.includes(`raise HttpError(409, "This team can't be deleted while it still has head coaches")`));
  assert.ok(del.includes(`raise HttpError(409, "This team can't be deleted while it still has classes")`));
  assert.ok(!del.includes("while it still has players"), "a cascade child is not a guard");
  assert.ok(del.indexOf("while it still has") < del.indexOf("sa.delete("));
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
// Phase 2 re-pinned these once: every list with a text title now takes `?q=` (src/model/lists.ts searchFieldsOf), which adds
// the search lines to each list route. Hooks still add nothing: the next change to these hashes must be one on purpose.
const BEFORE_HOOKS: Record<string, string> = {
  "src/fixtures/python-kitchen.spec.json": "f2f34047c432ccd673d7b4bd6711d384baa0bec80dd351662a03cabe0dfb3d75",
  "examples/http/blog.spec.json": "69621143b2bfeb0d9a3aa4a8cff4d3aca73cf32de2c6ce8c85192237ec92f41a",
  "examples/http/books.spec.json": "8e7f3e812b40db75ea3f9c59bda48e2836fb8b24bb2ebce470051206b98dfd00",
  "examples/http/contacts.spec.json": "2bbb2ecff6bd6502f3a9eea5c7208f13fbec7fca480d7fb5e61245d03ccbe54e",
  "examples/http/inventory.spec.json": "5cfc82f5b67cb90ff4a5a471582cc8a339b5d9ce5708d8e66fc59235b7e908d4",
  "examples/http/todos.spec.json": "00d89c5b7c312bc618d629c985cb501f2bef839c7d62a075ffd12fb423bf9471",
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
  assert.match(booking, /^from server\.hooks import HookContext$/m, "only what it uses: cancel is a transition now, not an action");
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
  const bookingCreate = handlerText(router(load("targets/booking/spec.json"), "Booking"), "create_row");
  assert.ok(bookingCreate.includes("booking_custom.before_create(body, ctx)"), bookingCreate);
  assert.ok(bookingCreate.indexOf("booking_custom.before_create(") < bookingCreate.indexOf("check_refs(conn, values)"), "the hook runs before the refs are checked");
  assert.ok(!bookingCreate.includes("after_create"), "an undeclared hook is not called");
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
  const m = buildApiModel({
    resources: [
      { name: "Team", path: "teams", fields: [{ name: "name", type: "string" }], refs: [], operations: ["create", "delete"], filters: [], counters: [], hooks: ["beforeDelete"] },
      { name: "Member", path: "members", fields: [{ name: "name", type: "string" }], refs: [{ resource: "Team", field: "teamId", onDelete: "restrict" }], operations: ["create"], filters: [], counters: [] },
    ],
  } as unknown as ApiSpec);
  const lines = handlerText(router(m, "Team"), "delete_row");
  assert.ok(lines.includes("current = load(conn, row_id)"));
  assert.ok(lines.indexOf("current = load(") < lines.indexOf("while it still has members"));
  assert.ok(lines.indexOf("while it still has members") < lines.indexOf("team_custom.before_delete("), "after the restrict guards");
  assert.ok(lines.includes("team_custom.before_delete(team_model.Team.model_validate(current._mapping), HookContext(db=conn))"), lines);
  assert.ok(lines.indexOf("team_custom.before_delete(") < lines.indexOf("sa.delete("));
  const tasks = handlerText(router(load("targets/projects/spec.json"), "Task"), "delete_row");
  assert.ok(!tasks.includes("current = load("), "without before_delete the delete is as before");
  const projects = handlerText(router(load("targets/projects/spec.json"), "Project"), "delete_row");
  assert.ok(projects.indexOf("while it still has tasks") >= 0 && !projects.includes("before_delete"));
});

test("one POST /<path>/{id}/<action> per action, through the runtime's action_route with the resource's loader", () => {
  const items = router(hooked(), "Item");
  assert.ok(items.includes(`    routes.add_api_route("/items/{id}/archive", action_route(db, "Item", load, item_model.Item, item_custom.archive), methods=["POST"])`), items);
  const m0 = buildApiModel({ resources: [{ name: "Note", path: "notes", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [], actions: [{ name: "pin" }] }] } as unknown as ApiSpec);
  assert.match(router(m0, "Note"), /^ {4}def load\(conn: sa\.Connection, row_id: str\) -> sa\.Row\[typing\.Any\]:$/m, "the loader exists for the actions");
  const m = buildApiModel({ resources: [{ name: "Book", path: "books", fields: [{ name: "title", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [], actions: [{ name: "mark-done" }, { name: "pass" }] }] } as unknown as ApiSpec);
  const books = router(m, "Book");
  assert.ok(books.includes(`"/books/{id}/mark-done", action_route(db, "Book", load, book_model.Book, book_custom.mark_done)`));
  assert.ok(books.includes(`"/books/{id}/pass", action_route(db, "Book", load, book_model.Book, book_custom.pass_)`), "a keyword action's function takes a trailing _; its route does not");
});

test("rendering a spec with hooks is deterministic", () => {
  const m = hooked();
  assert.equal(router(m, "Item"), router(m, "Item"));
});

// ── Business rules: state machines, guards and effects, aggregates, whileParent, server-set fields ────────

const rules = (): ApiModel => load("src/fixtures/python-rules.spec.json");

test("each transition is POST /<path>/{id}/<name>, besides the declared operations", () => {
  assert.deepEqual(routes(router(rules(), "Board")), [
    "DELETE /boards/{id}", "GET /boards", "GET /boards/{id}", "GET /boards/{id}/cards", "PATCH /boards/{id}", "POST /boards",
    "POST /boards/{id}/archive", "POST /boards/{id}/publish", "POST /boards/{id}/revive",
  ]);
  assert.deepEqual(routes(router(load("targets/booking/spec.json"), "Booking")), ["GET /bookings", "GET /bookings/{id}", "POST /bookings", "POST /bookings/{id}/cancel"]);
});

test("a transition: the row (404 first), then the from-states (409 naming the state), each guard, then one conditional UPDATE", () => {
  const text = router(rules(), "Board");
  const route = handlerText(text, "transition_publish");
  assert.ok(route.indexOf(`row_id = path_id(request, "Board")`) < route.indexOf("current = load(conn, row_id)"));
  assert.ok(route.includes("done = move_publish(conn, board_model.Board.model_validate(current._mapping))"), route);
  const move = text.slice(text.indexOf("    def move_publish("), text.indexOf("    def move_archive("));
  const order = [
    `if row.status not in ("draft",):`,
    `raise HttpError(409, f"cannot publish a board that is {row.status}; it must be draft")`,
    `count = conn.execute(sa.select(sa.func.count()).select_from(card_table.cards).where(card_table.cards.c["board_id"] == row.id, card_table.cards.c["stage"] != "done")).scalar_one()`,
    `if count < 1:`,
    `raise HttpError(409, f"cannot publish this board: it has {count} cards with stage not done; it needs at least 1")`,
    `moved = conn.execute(sa.update(board_table.boards).where(board_table.boards.c["id"] == row.id, board_table.boards.c["status"] == row.status).values({"status": "live"}).returning(*board_table.boards.c)).first()`,
    `raise HttpError(409, "the board changed while it was being moved; try again")`,
    `return board_model.Board.model_validate(moved._mapping)`,
  ];
  let at = -1;
  for (const s of order) {
    const i = move.indexOf(s);
    assert.ok(i > at, `${s} comes next in:\n${move}`);
    at = i;
  }
  const revive = text.slice(text.indexOf("    def move_revive("));
  assert.ok(revive.includes(`card_table.cards.c["points"] >= 5`), "a guard's where");
  assert.ok(revive.includes(`if count > 3:\n            raise HttpError(409, "a board with more than 3 big cards cannot be revived")`), "a guard's own message");
});

test("an effect runs after the move in the same transaction, with the moved row, the row before and the request body", () => {
  const text = router(rules(), "Board");
  assert.match(text, /^ {4}def move_archive\(conn: sa\.Connection, row: board_model\.Board, body: object\) -> board_model\.Board:$/m);
  assert.ok(text.includes(`return board_custom.archive(board_model.Board.model_validate(moved._mapping), row, body, HookContext(db=conn))`));
  const route = handlerText(text, "transition_archive");
  assert.ok(route.includes("body = request_json(request)"));
  assert.match(text, /^from server\.hooks import HookContext, request_json$/m);
  assert.match(text, /^from server import board_custom$/m);
  assert.doesNotMatch(text, /def move_publish\([^)]*body/, "a transition without an effect does not read the body");
});

test("aggregates: worked out from the children per request and added to every row a route answers", () => {
  const text = router(rules(), "Board");
  const present = text.slice(text.indexOf("    def present_all("), text.indexOf("    def present("));
  assert.ok(present.includes(`values["cardCount"] = {key: value for key, value in conn.execute(sa.select(card_table.cards.c["board_id"], sa.func.count()).where(card_table.cards.c["board_id"].in_(ids)).group_by(card_table.cards.c["board_id"]))}`), present);
  assert.ok(present.includes(`sa.func.coalesce(sa.func.sum(card_table.cards.c["points"]), 0)`), "a sum of no children is 0");
  assert.ok(present.includes(`card_table.cards.c["done"] == True`), "an aggregate's where");
  assert.ok(present.includes(`card_table.cards.c["stage"].in_(["doing", "done"])`));
  assert.ok(present.includes(`"cardCount": values["cardCount"].get(item["id"], 0), "totalPoints": values["totalPoints"].get(item["id"], 0), "low": values["low"].get(item["id"])`), "count and sum default to 0, min, max and avg to null");
  assert.ok(present.includes("js_number(value)"), "a number written as JavaScript writes it");
  assert.ok(handlerText(text, "create_row").includes("return JSONResponse(present(conn, answer(row)), status_code=201)"));
  assert.ok(handlerText(text, "list_rows").includes("present_all(conn, [answer(row) for row in conn.execute(query).all()])"));
  assert.ok(handlerText(text, "get_row").includes("present(conn, answer(load(conn, row_id)))"));
  assert.ok(handlerText(text, "update_row").includes("return JSONResponse(present(conn, answer(row)))"));
  assert.ok(handlerText(text, "transition_publish").includes(`present(conn, done.model_dump(mode="json", by_alias=True))`));
  const nested = handlerText(text, "nested_card");
  assert.ok(!nested.includes("present"), "a nested list answers the children's rows as they are, as the TypeScript router does");
});

test("whileParent: every write of a child checks its parent's state first; a 409 names the parent's state and the allowed ones", () => {
  const text = router(rules(), "Card");
  const check = (parentId: string): string => `parent_state = conn.execute(sa.select(board_table.boards.c["status"]).where(board_table.boards.c["id"] == ${parentId})).scalar_one_or_none()`;
  const create = handlerText(text, "create_row");
  assert.ok(create.includes(check(`values["board_id"]`)), create);
  assert.ok(create.includes(`if parent_state is not None and parent_state not in ("draft", "live"):`));
  assert.ok(create.includes(`raise HttpError(409, f"the board is {parent_state}; cards can only be added to a board that is draft or live")`));
  assert.ok(create.indexOf("parent_state =") < create.indexOf("check_refs(conn, values)"), "before the ref is checked: a missing parent is still the 400");
  const patch = handlerText(text, "update_row");
  assert.ok(patch.includes(check(`current._mapping["board_id"]`)), patch);
  assert.ok(patch.includes(`cards can only be changed in a board that is draft or live`));
  assert.ok(patch.includes(`if "board_id" in values and values["board_id"] != current._mapping["board_id"]:`), "a card moved to another board is added to it");
  assert.ok(patch.includes(check(`values["board_id"]`)));
  const del = handlerText(text, "delete_row");
  assert.ok(del.includes("current = load(conn, row_id)") && del.includes("cards can only be deleted from a board that is draft or live"), del);
  for (const name of ["counter_bump", "transition_start", "action_flag", "replace_row"]) assert.ok(handlerText(text, name).includes(check(`current._mapping["board_id"]`)), name);
  assert.ok(handlerText(text, "counter_bump").indexOf("parent_state =") < handlerText(text, "counter_bump").indexOf("integer_input("), "before the input is read, as the TypeScript router");
});

test("an action on a resource with whileParent or aggregates is written out, with the checks; otherwise it goes through action_route", () => {
  const text = router(rules(), "Card");
  assert.ok(!text.includes("action_route"), text);
  const flag = handlerText(text, "action_flag");
  assert.match(text, /@routes\.post\("\/cards\/\{id\}\/flag"\)/);
  assert.ok(flag.includes("body = request_json(request)"));
  assert.ok(flag.includes("done = card_custom.flag(card_model.Card.model_validate(current._mapping), body, HookContext(db=conn))"), flag);
  assert.ok(flag.includes(`return JSONResponse(done.model_dump(mode="json", by_alias=True))`));
});

test("an editable state: a PATCH or PUT that changes it must follow a transition from the current state (409 otherwise)", () => {
  const text = router(rules(), "Card");
  const move = text.slice(text.indexOf("    def check_move("), text.indexOf("    def move_start("));
  assert.ok(move.includes(`def check_move(current: sa.Row[typing.Any], to: object) -> None:`), move);
  assert.ok(move.includes(`if source == "todo" and to == "doing":\n            return`));
  assert.ok(move.includes(`if source == "done" and to == "todo":`));
  assert.ok(move.includes(`raise HttpError(409, f"A card cannot move from {source} to {to}")`));
  for (const [name, d] of [["update_row", "values"], ["replace_row", "sent"]] as const) {
    const h = handlerText(text, name);
    assert.ok(h.includes(`if "stage" in ${d} and ${d}["stage"] != current._mapping["stage"]:\n                check_move(current, ${d}["stage"])`), `${name}:\n${h}`);
  }
  const board = router(rules(), "Board");
  assert.ok(!board.includes("check_move"), "a state that is not editable is never set by PATCH: the input drops it");
});

test("a list filter may name a server-set field", () => {
  const orders = router(load("targets/orders/spec.json"), "Order");
  assert.ok(orders.includes(`filter_where(request.query_params, {"status": (order_table.orders.c["status"], "string")})`), orders);
});

test("create_app with --ui: GET (and HEAD) / redirects to /ui/ with a 302, and server/web.py's router serves /ui", () => {
  const plain = renderApp(kitchen());
  const app = renderApp(kitchen(), { ui: true });
  assert.equal(renderApp(kitchen(), {}), plain, "no options is no --ui");
  assert.ok(!plain.includes("web") && !plain.includes("RedirectResponse"), "without --ui nothing of the UI");
  assert.ok(app.includes("from server import web\n"), app);
  assert.ok(app.includes(`RedirectResponse("/ui/", status_code=302)`), app);
  assert.ok(app.includes(`app.add_api_route("/", to_ui, methods=["GET", "HEAD"])`), app);
  assert.ok(app.includes("app.include_router(web.router())"), app);
  for (const r of ["team", "player", "head_coach", "class_"]) assert.ok(app.includes(`app.include_router(${r}_router.router(db))`), r);
  assert.equal(renderApp(kitchen(), { ui: true }), app, "deterministic");
});

test("POST with an afterCreate hook answers the row as stored after the hook, read again in the same transaction", () => {
  const create = handlerText(router(hooked(), "Item"), "create_row");
  const hookAt = create.indexOf("item_custom.after_create(");
  assert.ok(hookAt >= 0, create);
  const reread = create.indexOf("row = conn.execute(sa.select(item_table.items).where(item_table.items.c[\"id\"] == row.id)).one()");
  assert.ok(reread > hookAt, `the row is read again after the hook:\n${create}`);
  assert.ok(create.indexOf("return JSONResponse(", reread) > reread);
});
