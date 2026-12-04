// The UI's form helpers: form strings to field values, the body a form sends, zod issues as field errors.
// Copied as is into every --ui app (test/web-form.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import type { FieldConfig, ResourceConfig } from "../src/web/runtime/config.ts";
import { displayOf, homeUrl } from "../src/web/runtime/config.ts";
import { coerce, fieldErrors, formBody, initialValues, readOnlyText } from "../src/web/runtime/form.ts";

const FIELDS: FieldConfig[] = [
  { name: "name", label: "Name", kind: "text", required: true },
  { name: "code", label: "Code", kind: "text", required: true, immutable: true },
  { name: "notes", label: "Notes", kind: "textarea", required: false },
  { name: "age", label: "Age", kind: "integer", required: true },
  { name: "height", label: "Height", kind: "number", required: false },
  { name: "goals", label: "Goals", kind: "integer", required: false, default: 0 },
  { name: "active", label: "Active", kind: "boolean", required: false, default: true },
  { name: "teamId", label: "Team", kind: "ref", required: true, ref: "teams" },
];
const field = (name: string): FieldConfig => FIELDS.find((f) => f.name === name)!;

test("coerce: numbers from text, never NaN; an empty number is left out", () => {
  assert.equal(coerce(field("age"), "12"), 12);
  assert.equal(coerce(field("height"), " 1.75 "), 1.75);
  assert.equal(coerce(field("height"), "-3e2"), -300);
  assert.equal(coerce(field("age"), ""), undefined);
  assert.equal(coerce(field("age"), "   "), undefined);
  for (const bad of ["12abc", "abc", "1,5", "Infinity", "NaN", "0x10"]) assert.equal(coerce(field("age"), bad), bad, bad);
  assert.equal(coerce(field("name"), "  Ada "), "  Ada ");
  assert.equal(coerce(field("active"), true), true);
  assert.equal(coerce(field("active"), false), false);
});

test("initialValues: defaults on create, the row's values on edit", () => {
  assert.deepEqual(initialValues(FIELDS), { name: "", code: "", notes: "", age: "", height: "", goals: "0", active: true, teamId: "" });
  const row = { id: "1", name: "Ada", code: "C1", notes: null, age: 30, height: 1.5, goals: 2, active: false, teamId: "t1" };
  assert.deepEqual(initialValues(FIELDS, row), { name: "Ada", code: "C1", notes: "", age: "30", height: "1.5", goals: "2", active: false, teamId: "t1" });
});

test("formBody: create sends every field with a value; an empty optional field is left out, an empty required one is sent blank", () => {
  const values = { name: "", code: "C1", notes: "", age: "12abc", height: "", goals: "0", active: false, teamId: "t1" };
  assert.deepEqual(formBody(FIELDS, values, "create"), { name: "", code: "C1", age: "12abc", goals: 0, active: false, teamId: "t1" });
});

test("formBody: edit never sends an immutable field", () => {
  const values = { name: "Ada", code: "C1", notes: "n", age: "30", height: "1.5", goals: "2", active: true, teamId: "t1" };
  assert.deepEqual(formBody(FIELDS, values, "edit"), { name: "Ada", notes: "n", age: 30, height: 1.5, goals: 2, active: true, teamId: "t1" });
});

test("readOnlyText: an immutable field on edit shows its value as text; a ref by its parent's display value", () => {
  assert.equal(readOnlyText(field("code"), "IMM-1"), "IMM-1");
  assert.equal(readOnlyText(field("notes"), ""), "");
  assert.equal(readOnlyText(field("active"), true), "Yes");
  assert.equal(readOnlyText(field("active"), false), "No");
  const teams = [{ id: "t1", label: "Rovers" }];
  assert.equal(readOnlyText(field("teamId"), "t1", teams), "Rovers");
  assert.equal(readOnlyText(field("teamId"), "t2", teams), "t2");
  assert.equal(readOnlyText(field("teamId"), "t1"), "t1");
});

const schema = z.object({
  name: z.string({ error: (iss) => (iss.input === undefined ? "name is required" : "name must be a string") }).refine((v) => v.trim() !== "", { error: "name must not be blank" }),
  age: z
    .number({ error: (iss) => (iss.input === undefined ? "age is required" : "age must be a number") })
    .int({ error: "age must be an integer" })
    .min(10, { error: "age must be at least 10" }),
  email: z.string().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { error: "email must be an email" }),
});

test("fieldErrors: the first message per field, none for a valid body", () => {
  assert.deepEqual(fieldErrors(schema, { name: "   ", age: "12abc", email: "nope" }), {
    name: "name must not be blank",
    age: "age must be a number",
    email: "email must be an email",
  });
  assert.deepEqual(fieldErrors(schema, { name: "Ada", email: "a@b.co" }), { age: "age is required" });
  assert.deepEqual(fieldErrors(schema, { name: "Ada", age: 5.5, email: "a@b.co" }), { age: "age must be an integer" });
  assert.deepEqual(fieldErrors(schema, { name: "Ada", age: 30, email: "a@b.co" }), {});
});

const team: ResourceConfig = {
  path: "teams",
  title: "Teams",
  singular: "Team",
  display: ["name"],
  fields: FIELDS.slice(0, 2),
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
  newestLast: false,
  createSchema: schema,
  editSchema: null,
  api: undefined as unknown as ResourceConfig["api"],
  store: undefined as unknown as ResourceConfig["store"],
};

test("displayOf: the title fields joined, else the resource and the start of the id, never the whole id", () => {
  assert.equal(displayOf(team, { id: "1", name: "Rovers" }), "Rovers");
  const id = "3f2a1c8e-0b7d-4c1e-9a55-0d6f2b9e7a10";
  assert.equal(displayOf(team, { id, name: "" }), "Team 3F2A1C");
  assert.equal(displayOf({ ...team, display: [] }, { id, name: "Rovers" }), "Team 3F2A1C");
  assert.equal(displayOf({ ...team, display: ["name", "city"] }, { id, name: "Rovers", city: "Leeds" }), "Rovers \u00b7 Leeds");
  assert.equal(displayOf({ ...team, display: ["name", "city"] }, { id, name: "Rovers", city: "" }), "Rovers", "a blank part is left out");
});

test("homeUrl: the list when there is one, else the new page", () => {
  assert.equal(homeUrl(team), "/ui/teams");
  assert.equal(homeUrl({ ...team, list: false }), "/ui/teams/new");
});
