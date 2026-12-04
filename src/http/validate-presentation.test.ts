import { test } from "node:test";
import { strict as assert } from "node:assert";
import type { ApiSpec } from "./spec";
import { presentationErrors } from "./validate-presentation";
import { buildApiModel, titleFieldsOf } from "../model/api-model";

const OPS = ["create", "list", "get"];
const spec = (extra: Record<string, unknown> = {}, fields: Record<string, unknown>[] = []): ApiSpec =>
  ({
    resources: [
      {
        name: "Claim", path: "claims",
        fields: [{ name: "number", type: "string" }, { name: "note", type: "string", optional: true }, { name: "amount", type: "number" }, { name: "status", type: "string", values: ["new", "paid"], default: "new" }, ...fields],
        refs: [], operations: OPS, filters: [], counters: [], ...extra,
      },
    ],
  }) as unknown as ApiSpec;
const says = (s: ApiSpec, part: string): void => assert.ok(presentationErrors(s).some((e) => e.includes(part)), `${part} in ${JSON.stringify(presentationErrors(s))}`);

test("a title names plain text fields of the resource, at most three, once each", () => {
  assert.deepEqual(presentationErrors(spec({ title: "number" })), []);
  assert.deepEqual(presentationErrors(spec({ title: ["number", "note"] })), []);
  says(spec({ title: "nope" }), 'Claim.title names "nope", which is not a field of Claim (number, note, amount, status)');
  says(spec({ title: "amount" }), "must be a plain text field");
  says(spec({ title: "status" }), "must be a plain text field");
  says(spec({ title: ["number", "number"] }), 'lists "number" twice');
  says(spec({ title: ["number", "note", "number", "note"] }), "names 4 fields; at most 3");
  says(spec({ title: [] }), "must be a field name or an array of 1 to 3");
  says(spec({ title: 7 }), "must be a field name or an array of 1 to 3");
});

test("tones belong on a field with values, name its values and use the five tones", () => {
  assert.deepEqual(presentationErrors(spec({}, [{ name: "mood", type: "string", values: ["ok", "bad"], default: "ok", tones: { bad: "danger", ok: "info" } }])), []);
  says(spec({}, [{ name: "plain", type: "string", tones: { a: "success" } }]), "tones only applies to a field with values");
  says(spec({}, [{ name: "mood", type: "string", values: ["ok"], default: "ok", tones: { fine: "success" } }]), '"fine" is not one of the values (ok)');
  says(spec({}, [{ name: "mood", type: "string", values: ["ok"], default: "ok", tones: { ok: "purple" } }]), "must be one of success, neutral, warning, danger, info");
  says(spec({}, [{ name: "mood", type: "string", values: ["ok"], default: "ok", tones: [] }]), "must be an object");
});

test("a state machine's tones name its states, and are not also on the field", () => {
  const sm = (tones: unknown, fieldTones?: unknown): ApiSpec => {
    const s = spec({ stateMachine: { field: "status", tones, transitions: [{ name: "pay", from: ["new"], to: "paid" }] } });
    if (fieldTones) (s.resources[0]!.fields.find((f) => f.name === "status") as unknown as Record<string, unknown>).tones = fieldTones;
    return s;
  };
  assert.deepEqual(presentationErrors(sm({ paid: "success" })), []);
  says(sm({ lost: "danger" }), '"lost" is not one of the values (new, paid)');
  says(sm({ paid: "success" }, { paid: "success" }), "either on the field or on the stateMachine, not both");
});

test("the title is the first required text field called name, title, label... else the first text field", () => {
  const fieldsOf = (...names: [string, Record<string, unknown>?][]) =>
    ({ name: "R", path: "rs", fields: names.map(([name, extra]) => ({ name, type: "string", ...extra })), refs: [], operations: OPS, filters: [], counters: [] }) as unknown as ApiSpec["resources"][number];
  assert.deepEqual(titleFieldsOf(fieldsOf(["code"], ["title"], ["name"])).fields, ["name"], "name beats title beats code, whatever the order");
  assert.deepEqual(titleFieldsOf(fieldsOf(["note", { optional: true }], ["subject"])).fields, ["subject"]);
  assert.deepEqual(titleFieldsOf(fieldsOf(["name", { optional: true }], ["other"])).fields, ["name"], "an optional name is not required, so the first text field wins, which is that name");
  assert.deepEqual(titleFieldsOf(fieldsOf(["state", { values: ["a"], default: "a" }], ["when", { format: "date" }], ["gist"])).fields, ["gist"], "values and dates do not name a record");
  assert.deepEqual(titleFieldsOf(fieldsOf(["state", { values: ["a"], default: "a" }])).fields, [], "no text field: none");
  assert.equal(titleFieldsOf(fieldsOf(["name"])).declared, false);
  const declared = titleFieldsOf({ ...fieldsOf(["name"], ["code"]), title: ["code", "name"] });
  assert.deepEqual(declared, { fields: ["code", "name"], declared: true });
  const model = buildApiModel(spec({ title: "note" }));
  assert.deepEqual(model.resources[0]!.titleFields, ["note"]);
  assert.equal(model.resources[0]!.titleDeclared, true);
});
