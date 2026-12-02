// A resource's UI store: filters and their draft, ticked rows, the new-row draft. Copied as is into every --ui app
// (test/web-store.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createPageStore, selectedAmong } from "../src/web/runtime/store.ts";

test("a new store has no filters, nothing ticked and no draft", () => {
  const s = createPageStore().getState();
  assert.deepEqual([s.filters, s.filterDraft, s.selected, s.formDraft], [{}, {}, [], null]);
});

test("the filter draft is shown only on apply, and applying clears the selection", () => {
  const store = createPageStore();
  store.getState().setFilterDraft("done", "true");
  store.getState().toggleSelected("a");
  assert.deepEqual(store.getState().filters, {}, "typing does not filter");
  store.getState().applyFilters();
  assert.deepEqual(store.getState().filters, { done: "true" });
  assert.deepEqual(store.getState().selected, []);
  store.getState().setFilterDraft("done", "");
  assert.deepEqual(store.getState().filters, { done: "true" }, "the applied filters are a copy, not the draft");
});

test("ticking toggles a row, setSelected replaces the selection without repeats", () => {
  const store = createPageStore();
  const { toggleSelected, setSelected } = store.getState();
  toggleSelected("a");
  toggleSelected("b");
  toggleSelected("a");
  assert.deepEqual(store.getState().selected, ["b"]);
  setSelected(["c", "c", "d"]);
  assert.deepEqual(store.getState().selected, ["c", "d"]);
  setSelected([]);
  assert.deepEqual(store.getState().selected, []);
});

test("the new-row draft is kept as a copy and cleared on demand", () => {
  const store = createPageStore();
  const values = { title: "half", done: false };
  store.getState().saveFormDraft(values);
  values.title = "changed later";
  assert.deepEqual(store.getState().formDraft, { title: "half", done: false });
  store.getState().clearFormDraft();
  assert.equal(store.getState().formDraft, null);
});

test("two stores do not share state", () => {
  const a = createPageStore();
  const b = createPageStore();
  a.getState().toggleSelected("x");
  assert.deepEqual(b.getState().selected, []);
});

test("selectedAmong: only ticked rows still shown, in the order shown", () => {
  assert.deepEqual(selectedAmong(["c", "a", "gone"], [{ id: "a" }, { id: "b" }, { id: "c" }]), ["a", "c"]);
  assert.deepEqual(selectedAmong([], [{ id: "a" }]), []);
});
