import { test } from "node:test";
import { strict as assert } from "node:assert";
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
