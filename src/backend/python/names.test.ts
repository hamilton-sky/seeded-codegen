import { test } from "node:test";
import { strict as assert } from "node:assert";
import { attrName, columnName, importNames, moduleName, pyNum, pyStr, tableVar, testName } from "./names";

test("a resource's module is its name in snake case, with a trailing _ after a Python keyword", () => {
  assert.equal(moduleName({ name: "Todo" }), "todo");
  assert.equal(moduleName({ name: "OrderLine" }), "order_line");
  assert.equal(moduleName({ name: "HeadCoach" }), "head_coach");
  assert.equal(moduleName({ name: "Class" }), "class_");
  assert.equal(moduleName({ name: "Import" }), "import_");
  assert.equal(moduleName({ name: "Lambda" }), "lambda_");
});

test("a resource's module never takes a name server/tables/__init__.py binds (the submodule would replace it)", () => {
  assert.equal(moduleName({ name: "Metadata" }), "metadata_");
  assert.equal(moduleName({ name: "Now" }), "now_");
  assert.equal(moduleName({ name: "NewId" }), "new_id_");
  assert.equal(moduleName({ name: "Uuid" }), "uuid_");
  assert.equal(moduleName({ name: "Datetime" }), "datetime_");
  assert.equal(moduleName({ name: "Sa" }), "sa_");
  assert.equal(moduleName({ name: "Meta" }), "meta");
});

test("a field's attribute is snake case, safe against keywords and Pydantic's own attributes", () => {
  assert.equal(attrName("title"), "title");
  assert.equal(attrName("teamId"), "team_id");
  assert.equal(attrName("from"), "from_");
  assert.equal(attrName("import"), "import_");
  assert.equal(attrName("json"), "json_");
  assert.equal(attrName("schema"), "schema_");
  assert.equal(attrName("copy"), "copy_");
  assert.equal(attrName("validate"), "validate_");
  // Names the generated model files use in annotations would be shadowed inside the class body.
  assert.equal(attrName("str"), "str_");
  assert.equal(attrName("datetime"), "datetime_");
});

test("columns and tables are named as the TypeScript app names them", () => {
  assert.equal(columnName("roomId"), "room_id");
  assert.equal(columnName("from"), "from");
  assert.equal(tableVar({ path: "order-lines" }), "order_lines");
  assert.equal(tableVar({ path: "teams" }), "teams");
});

test("Python literals: a JSON string is a Python str; numbers as JavaScript writes them", () => {
  assert.equal(pyStr('a "b" \\ \u0000'), '"a \\"b\\" \\\\ \\u0000"');
  assert.equal(pyNum(10), "10");
  assert.equal(pyNum(-0), "0");
  assert.equal(pyNum(0.5), "0.5");
  assert.equal(pyNum(1e21), "1e+21");
});

test("test names come from titles, unique within a file", () => {
  const used = new Set<string>();
  assert.equal(testName("GET / is 404 with a JSON error", used), "test_get_is_404_with_a_json_error");
  assert.equal(testName("GET / is 404 with a JSON error!", used), "test_get_is_404_with_a_json_error_2");
  assert.equal(testName("Todo: create is 201 with a string id", used), "test_todo_create_is_201_with_a_string_id");
});

test("import names are in ruff's isort order: constants, classes, then the rest", () => {
  assert.equal(importNames(["validate", "HttpError", "found", "MAX_SAFE_INTEGER", "path_id"]), "MAX_SAFE_INTEGER, HttpError, found, path_id, validate");
});
