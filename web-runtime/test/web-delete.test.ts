import { test } from "node:test";
import { strict as assert } from "node:assert";
import { deleteCopy, deleteManyCopy, type Consequence, type ResourceConfig } from "../src/web/runtime/config.ts";

const tasks: Consequence = { child: "tasks", plural: "tasks", singular: "task", onDelete: "cascade", count: { nested: true } };
const notes: Consequence = { child: "notes", plural: "notes", singular: "note", onDelete: "restrict", count: { field: "noteCount" } };

const project = {
  path: "projects",
  title: "Projects",
  singular: "Project",
  display: ["name"],
  consequences: [tasks, notes],
} as unknown as ResourceConfig;
const row = { id: "3f2a1c8e-0b7d-4c1e-9a55-0d6f2b9e7a10", name: "Roof" };

test("a cascade child is named with its count, and the title names the record", () => {
  const copy = deleteCopy(project, row, { tasks: 3, notes: 0 });
  assert.equal(copy.title, "Delete “Roof”?");
  assert.equal(copy.confirmLabel, "Delete project");
  assert.equal(copy.description, "This deletes the project and its 3 tasks. You can't undo this.");
  assert.equal(copy.blocked, undefined);
});

test("one child is singular, none is left out, an unknown count still names the child", () => {
  assert.equal(deleteCopy(project, row, { tasks: 1, notes: 0 }).description, "This deletes the project and its 1 task. You can't undo this.");
  assert.equal(deleteCopy(project, row, { tasks: 0, notes: 0 }).description, "This deletes the project. You can't undo this.");
  assert.equal(deleteCopy(project, row, { notes: 0 }).description, "This deletes the project and any tasks it has. You can't undo this.");
});

test("a restrict child that has rows is named in the dialog as what stops the delete", () => {
  const copy = deleteCopy(project, row, { tasks: 2, notes: 4 });
  assert.equal(copy.blocked, true);
  assert.equal(copy.description, "It still has 4 notes, so it can't be deleted until they are deleted or moved.");
});

test("a restrict child whose count is unknown is named in the dialog", () => {
  const copy = deleteCopy({ ...project, consequences: [{ ...notes, count: null }] }, row, {});
  assert.equal(copy.description, "This deletes the project. It can't be deleted while it has notes. You can't undo this.");
});

test("a resource nothing refers to says only that it cannot be undone", () => {
  assert.equal(deleteCopy({ ...project, consequences: undefined }, row, {}).description, "This deletes the project. You can't undo this.");
});

test("deleting several lists up to three titles, then how many more", () => {
  const rows = ["Roof", "Floor", "Door", "Wall", "Gate"].map((name, i) => ({ id: String(i), name }));
  assert.deepEqual(deleteManyCopy(project, rows.slice(0, 1)), {
    title: "Delete 1 project?",
    description: "This deletes “Roof”, and their tasks. You can't undo this.",
    confirmLabel: "Delete 1 project",
  });
  const many = deleteManyCopy({ ...project, consequences: [] }, rows);
  assert.equal(many.title, "Delete 5 projects?");
  assert.equal(many.description, "This deletes “Roof”, “Floor”, “Door” and 2 more. You can't undo this.");
  assert.equal(many.confirmLabel, "Delete 5 projects");
});
