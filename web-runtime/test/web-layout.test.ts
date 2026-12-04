// The layout views' plumbing: the query parameters of the sheet, tabs and board, the toasts, the overview's numbers
// and what makes a list a board. Copied as is into every --ui app (test/web-layout.test.ts).
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { boardable, movesFrom, type ResourceConfig } from "../src/web/runtime/config.ts";
import { aggregateTotal, countsByState } from "../src/web/runtime/dashboard.ts";
import { modeParam, openParam, tabParam, viewParam, withParams } from "../src/web/runtime/router.ts";
import { clearToasts, dismissToast, MAX_TOASTS, shortTitle, toast, toastCopy, toastsSnapshot } from "../src/web/runtime/toast-store.ts";

test("openParam, tabParam, viewParam and modeParam read the query and ignore what they do not know", () => {
  assert.equal(openParam("?open=abc"), "abc");
  assert.equal(openParam("?open="), null);
  assert.equal(openParam(""), null);
  assert.equal(tabParam("?page=2&tab=tasks"), "tasks");
  assert.equal(tabParam("?tab="), null);
  assert.equal(viewParam("?view=board"), "board");
  assert.equal(viewParam("?view=table"), "table");
  assert.equal(viewParam("?view=cards"), null);
  assert.equal(modeParam("?open=1&mode=edit"), "edit");
  assert.equal(modeParam("?open=1&mode=other"), "view");
  assert.equal(modeParam(""), "view");
});

test("withParams sets and removes keys and keeps the others", () => {
  assert.equal(withParams("/ui/tasks", "", { open: "7" }), "/ui/tasks?open=7");
  assert.equal(withParams("/ui/tasks", "?page=2&open=7", { open: null }), "/ui/tasks?page=2");
  assert.equal(withParams("/ui/tasks", "?open=7", { open: null }), "/ui/tasks");
  assert.equal(withParams("/ui/tasks", "?open=7", { mode: "edit" }), "/ui/tasks?open=7&mode=edit");
  assert.equal(withParams("/ui/tasks", "?view=board", { view: "table" }), "/ui/tasks?view=table");
});

const task = (over: Partial<ResourceConfig> = {}): ResourceConfig =>
  ({
    path: "tasks",
    title: "Tasks",
    singular: "Task",
    display: ["title"],
    fields: [{ name: "status", label: "Status", kind: "select", required: false, options: ["todo", "doing", "done"] }],
    list: true,
    get: true,
    edit: "PATCH",
    delete: true,
    filters: [],
    paginate: null,
    counters: [],
    nested: [],
    view: "table",
    detail: "page",
    childTabs: false,
    newestLast: true,
    stateField: "status",
    actions: [
      { name: "start", label: "Start", field: "status", from: ["todo"], to: "doing" },
      { name: "finish", label: "Finish", field: "status", from: ["doing"], to: "done" },
      { name: "stop", label: "Back", field: "status", from: ["doing"], to: "todo" },
      { name: "archive", label: "Archive" },
    ],
    createSchema: undefined as unknown as ResourceConfig["createSchema"],
    editSchema: null,
    api: undefined as unknown as ResourceConfig["api"],
    store: undefined as unknown as ResourceConfig["store"],
    ...over,
  }) as ResourceConfig;

test("boardable: a state machine with 3 to 7 states, or whenever the spec asks for a board", () => {
  assert.equal(boardable(task()), true);
  const two = task({ fields: [{ name: "status", label: "Status", kind: "select", required: false, options: ["open", "closed"] }] });
  assert.equal(boardable(two), false);
  assert.equal(boardable({ ...two, view: "board" }), true);
  const eight = task({ fields: [{ name: "status", label: "Status", kind: "select", required: false, options: Array.from({ length: 8 }, (_, i) => `s${i}`) }] });
  assert.equal(boardable(eight), false);
  assert.equal(boardable(task({ stateField: undefined })), false);
  assert.equal(boardable(task({ list: false })), false);
});

test("movesFrom: the transitions that leave a state, and nothing for an action that is not a move", () => {
  assert.deepEqual(movesFrom(task(), "todo").map((a) => a.name), ["start"]);
  assert.deepEqual(movesFrom(task(), "doing").map((a) => a.name), ["finish", "stop"]);
  assert.deepEqual(movesFrom(task(), "done"), []);
});

test("the overview's numbers: totals by operation, and a count per state in the machine's order", () => {
  const rows = [{ id: "1", total: 4, status: "todo" }, { id: "2", total: 6, status: "done" }, { id: "3", status: "todo" }];
  const agg = (op: "count" | "sum" | "min" | "max" | "avg") => aggregateTotal(rows, { name: "total", label: "Total", op });
  assert.equal(agg("sum"), 10);
  assert.equal(agg("count"), 10);
  assert.equal(agg("min"), 4);
  assert.equal(agg("max"), 6);
  assert.equal(agg("avg"), 5);
  assert.equal(aggregateTotal([{ id: "1" }], { name: "total", label: "Total", op: "max" }), null);
  assert.deepEqual(countsByState(rows, "status", ["todo", "doing", "done"]), [{ value: "todo", count: 2 }, { value: "doing", count: 0 }, { value: "done", count: 1 }]);
});

beforeEach(() => clearToasts());

test("toasts: newest last, at most three, dismissed by id", () => {
  const a = toast("one");
  toast("two");
  toast("three");
  toast("four");
  assert.equal(toastsSnapshot().length, MAX_TOASTS);
  assert.deepEqual(toastsSnapshot().map((t) => t.message), ["two", "three", "four"]);
  assert.ok(!toastsSnapshot().some((t) => t.id === a));
  dismissToast(toastsSnapshot()[0]!.id);
  assert.deepEqual(toastsSnapshot().map((t) => t.message), ["three", "four"]);
  dismissToast("nope");
  assert.equal(toastsSnapshot().length, 2);
});

test("toast copy names the thing and cuts a long title", () => {
  const resource = task();
  const row = { id: "abc", title: "Write the plan" };
  assert.equal(toastCopy.created(resource, row), "Task “Write the plan” created.");
  assert.equal(toastCopy.saved(resource, row), "Changes to “Write the plan” saved.");
  assert.equal(toastCopy.deleted(resource, row), "Task “Write the plan” deleted.");
  assert.equal(toastCopy.deletedMany(resource, 1), "1 task deleted.");
  assert.equal(toastCopy.deletedMany(resource, 3), "3 tasks deleted.");
  assert.equal(toastCopy.moved(resource, row, "done"), "“Write the plan” is now done.");
  assert.ok([...shortTitle("x".repeat(200))].length <= 60);
  assert.equal(shortTitle("short"), "short");
});
