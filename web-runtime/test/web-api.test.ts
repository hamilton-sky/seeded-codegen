// The UI's API client: JSON over fetch, the server's {"error"} as an ApiError, and the per-resource calls.
// Copied as is into every --ui app (test/web-api.test.ts).
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, request, resourceApi } from "../src/web/runtime/api.ts";

type Call = { url: string; method: string; body: unknown; type: string | null };

const realFetch = globalThis.fetch;
let calls: Call[] = [];

/** Answers each fetch with the next of `answers` ([status, body]) and records the request. */
function stub(...answers: [number, unknown][]): void {
  calls = [];
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    calls.push({ url: String(input), method: init?.method ?? "GET", body: init?.body === undefined ? undefined : JSON.parse(String(init.body)), type: headers.get("content-type") });
    const [status, body] = answers.shift() ?? [500, { error: "no answer stubbed" }];
    return new Response(body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body), { status });
  };
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("request: sends JSON and parses the answer", async () => {
  stub([201, { id: "1", name: "x" }]);
  assert.deepEqual(await request("POST", "/teams", { name: "x" }), { id: "1", name: "x" });
  assert.deepEqual(calls, [{ url: "/teams", method: "POST", body: { name: "x" }, type: "application/json" }]);
});

test("request: a 204 with no body is undefined", async () => {
  stub([204, undefined]);
  assert.equal(await request("DELETE", "/teams/1"), undefined);
  assert.equal(calls[0]!.type, null);
});

test("request: a 4xx is an ApiError carrying the status and the server's message", async () => {
  stub([409, { error: "name must be unique" }]);
  await assert.rejects(request("POST", "/teams", {}), (e: unknown) => e instanceof ApiError && e.status === 409 && e.message === "name must be unique");
});

test("request: an error answer without a JSON message still names the status", async () => {
  stub([502, "<html>bad gateway</html>"]);
  await assert.rejects(request("GET", "/teams"), (e: unknown) => e instanceof ApiError && e.status === 502 && /502/.test(e.message));
});

test("request: a network failure is an ApiError with status 0", async () => {
  calls = [];
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  await assert.rejects(request("GET", "/teams"), (e: unknown) => e instanceof ApiError && e.status === 0 && /fetch failed/.test(e.message));
});

test("resourceApi: list sends the filters that have a value; get, create, edit, remove, children, counter", async () => {
  const api = resourceApi<{ id: string }, { name: string }, { name: string }>("teams", { edit: "PATCH", paginate: null });
  stub([200, [{ id: "1" }]], [200, { id: "1" }], [201, { id: "2" }], [200, { id: "1" }], [204, undefined], [200, []], [200, { id: "1" }]);
  assert.deepEqual(await api.list({ active: "true", name: "" }, 1), [{ id: "1" }]);
  await api.get("a/b");
  await api.create({ name: "x" });
  await api.edit("1", { name: "y" });
  await api.remove("1");
  await api.children("1", "players");
  await api.counter("1", "score", { by: 2 });
  assert.deepEqual(
    calls.map((c) => `${c.method} ${c.url}`),
    ["GET /teams?active=true", "GET /teams/a%2Fb", "POST /teams", "PATCH /teams/1", "DELETE /teams/1", "GET /teams/1/players", "POST /teams/1/score"],
  );
  assert.deepEqual(calls[6]!.body, { by: 2 });
});

test("resourceApi: edit sends PUT when the resource replaces", async () => {
  const api = resourceApi<{ id: string }, object, object>("todos", { edit: "PUT", paginate: null });
  stub([200, { id: "1" }]);
  await api.edit("1", {});
  assert.equal(calls[0]!.method, "PUT");
});

test("resourceApi: a paginated list asks for one page of defaultLimit rows and returns its items", async () => {
  const api = resourceApi<{ id: string }>("contacts", { edit: null, paginate: { defaultLimit: 2, maxLimit: 5 } });
  stub([200, { items: [{ id: "3" }], total: 3 }]);
  assert.deepEqual(await api.list({ name: "a b" }, 2), [{ id: "3" }]);
  assert.equal(calls[0]!.url, "/contacts?name=a+b&limit=2&offset=2");
});

test("resourceApi: listAll reads a paginated list page by page with maxLimit rows each", async () => {
  const api = resourceApi<{ id: string }>("contacts", { edit: null, paginate: { defaultLimit: 2, maxLimit: 2 } });
  stub([200, { items: [{ id: "1" }, { id: "2" }], total: 5 }], [200, { items: [{ id: "3" }, { id: "4" }], total: 5 }], [200, { items: [{ id: "5" }], total: 5 }]);
  assert.deepEqual((await api.listAll()).map((r) => r.id), ["1", "2", "3", "4", "5"]);
  assert.deepEqual(
    calls.map((c) => c.url),
    ["/contacts?limit=2&offset=0", "/contacts?limit=2&offset=2", "/contacts?limit=2&offset=4"],
  );
});

test("resourceApi: listAll of an unpaginated list is one request", async () => {
  const api = resourceApi<{ id: string }>("teams", { edit: null, paginate: null });
  stub([200, [{ id: "1" }]]);
  assert.deepEqual(await api.listAll(), [{ id: "1" }]);
  assert.equal(calls.length, 1);
});

test("request: a refusal that names a field carries it on the ApiError, and one that does not has none", async () => {
  stub([400, { error: "Enter a name", field: "name" }]);
  await assert.rejects(request("POST", "/teams", {}), (e: unknown) => e instanceof ApiError && e.status === 400 && e.message === "Enter a name" && e.field === "name");
  stub([409, { error: "A team with this name already exists" }]);
  await assert.rejects(request("POST", "/teams", {}), (e: unknown) => e instanceof ApiError && e.field === undefined);
});
