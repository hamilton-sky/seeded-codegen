// The UI's server state: query keys, optimistic edits and deletes, rollback, and what a change makes stale.
// Copied as is into every --ui app (test/web-cache.test.ts).
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { afterChange, createQueryClient, holds, keys, optimisticEdit, optimisticRemove, rollback, settleRow } from "../src/web/runtime/cache.ts";

const rows = () => [
  { id: "1", title: "a", done: false },
  { id: "2", title: "b", done: false },
];

/** Every client a test made: cleared after it, so no garbage-collection timer keeps the test process alive. */
const made: QueryClient[] = [];
afterEach(() => {
  for (const c of made.splice(0)) c.clear();
});

/** A client holding the todos list (page 1, no filters), every todo, todo 1, and project p's nested todos. */
function seeded() {
  const client = createQueryClient();
  made.push(client);
  client.setQueryData(keys.list("todos", {}, 1), rows());
  client.setQueryData(keys.all("todos"), rows());
  client.setQueryData(keys.row("todos", "1"), rows()[0]);
  client.setQueryData(keys.children("projects", "p", "todos"), rows());
  client.setQueryData(keys.row("projects", "p"), { id: "p", name: "P" });
  return client;
}

test("keys: every key starts with the resource's path; holds() also finds the nested lists showing its rows", () => {
  assert.deepEqual(keys.list("todos", { done: "true" }, 2), ["todos", "list", { done: "true" }, 2]);
  assert.deepEqual(keys.children("projects", "p", "todos"), ["projects", "row", "p", "children", "todos"]);
  assert.ok(holds({ queryKey: keys.children("projects", "p", "todos") }, "todos"));
  assert.ok(holds({ queryKey: keys.row("todos", "1") }, "todos"));
  assert.ok(!holds({ queryKey: keys.row("projects", "p") }, "todos"));
});

test("a refused request is not retried", () => {
  const client = createQueryClient();
  made.push(client);
  assert.equal(client.getDefaultOptions().queries?.retry, false);
  assert.equal(client.getDefaultOptions().mutations?.retry, false);
});

test("optimisticEdit shows the edit in the row and every list holding it; rollback puts it back", async () => {
  const client = seeded();
  const saved = await optimisticEdit(client, "todos", "1", { done: true });
  assert.deepEqual(client.getQueryData(keys.row("todos", "1")), { id: "1", title: "a", done: true });
  for (const key of [keys.list("todos", {}, 1), keys.all("todos"), keys.children("projects", "p", "todos")])
    assert.deepEqual((client.getQueryData(key) as { done: boolean }[]).map((r) => r.done), [true, false], JSON.stringify(key));
  rollback(client, saved);
  assert.deepEqual(client.getQueryData(keys.row("todos", "1")), rows()[0]);
  assert.deepEqual(client.getQueryData(keys.list("todos", {}, 1)), rows());
  assert.deepEqual(client.getQueryData(keys.children("projects", "p", "todos")), rows());
});

test("optimisticRemove takes rows out of every list; rollback brings them back", async () => {
  const client = seeded();
  const saved = await optimisticRemove(client, "todos", ["2"]);
  for (const key of [keys.list("todos", {}, 1), keys.all("todos"), keys.children("projects", "p", "todos")])
    assert.deepEqual((client.getQueryData(key) as { id: string }[]).map((r) => r.id), ["1"], JSON.stringify(key));
  rollback(client, saved);
  assert.deepEqual(client.getQueryData(keys.list("todos", {}, 1)), rows());
});

test("afterChange drops what no page shows, keeps the answered row, and leaves other resources alone", async () => {
  const client = seeded();
  settleRow(client, "todos", { id: "1", title: "a2", done: true });
  await afterChange(client, "todos", { keep: "1" });
  assert.equal(client.getQueryData(keys.list("todos", {}, 1)), undefined, "the list loads afresh next time");
  assert.equal(client.getQueryData(keys.children("projects", "p", "todos")), undefined, "so does the nested list");
  assert.deepEqual(client.getQueryData(keys.row("todos", "1")), { id: "1", title: "a2", done: true });
  assert.deepEqual(client.getQueryData(keys.row("projects", "p")), { id: "p", name: "P" });
});

test("afterChange refetches a list a page is showing, and never a deleted row a page still shows", async () => {
  const client = seeded();
  let listFetches = 0;
  let rowFetches = 0;
  const list = new QueryObserver(client, {
    queryKey: keys.list("todos", {}, 1),
    queryFn: async () => {
      listFetches++;
      return [rows()[0]];
    },
    staleTime: Infinity,
  });
  const row = new QueryObserver(client, {
    queryKey: keys.row("todos", "2"),
    queryFn: async () => {
      rowFetches++;
      throw new Error("404");
    },
    staleTime: Infinity,
  });
  client.setQueryData(keys.row("todos", "2"), rows()[1]);
  const stop = [list.subscribe(() => undefined), row.subscribe(() => undefined)];
  await afterChange(client, "todos", { gone: ["2"] });
  assert.equal(listFetches, 1, "the shown list refetched");
  assert.equal(rowFetches, 0, "the deleted row was not asked for again");
  assert.deepEqual(client.getQueryData(keys.list("todos", {}, 1)), [rows()[0]]);
  for (const s of stop) s();
});
