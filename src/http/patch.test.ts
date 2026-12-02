import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applySpecPatch, parsePointer, specDiff } from "./patch";
import { editSpec } from "../backend/edit";
import type { ApiSpec } from "./spec";

const helpdesk = (): ApiSpec => JSON.parse(readFileSync(join(__dirname, "..", "..", "examples", "business", "helpdesk.spec.json"), "utf8")) as ApiSpec;
const ok = (r: ReturnType<typeof applySpecPatch>): ApiSpec => {
  assert.ok("spec" in r, JSON.stringify(r));
  return (r as { spec: ApiSpec }).spec;
};
const refused = (r: { errors: string[] } | object): string => {
  assert.ok("errors" in r, `refused: ${JSON.stringify(r).slice(0, 200)}`);
  return (r as { errors: string[] }).errors.join("\n");
};

test("parsePointer unescapes ~1 and ~0 and refuses a path without a leading slash", () => {
  assert.deepEqual(parsePointer("/a~1b/c~0d/0"), ["a/b", "c~d", "0"]);
  assert.deepEqual(parsePointer(""), []);
  assert.equal(parsePointer("resources"), null);
});

test("array segments may be names: a resource by name, a field by name, a ref by its field", () => {
  const s = ok(applySpecPatch(helpdesk(), [
    { op: "replace", path: "/resources/Ticket/fields/priority/default", value: "high" },
    { op: "replace", path: "/resources/Comment/refs/ticketId/onDelete", value: "restrict" },
    { op: "add", path: "/resources/Ticket/stateMachine/transitions/-", value: { name: "cancel", from: ["open"], to: "closed" } },
  ]));
  const ticket = s.resources.find((r) => r.name === "Ticket")!;
  assert.equal(ticket.fields.find((f) => f.name === "priority")!.default, "high");
  assert.equal(s.resources.find((r) => r.name === "Comment")!.refs[0]!.onDelete, "restrict");
  assert.equal(ticket.stateMachine!.transitions.at(-1)!.name, "cancel");
});

test("indices still work, and a patch applies whole or not at all", () => {
  const before = helpdesk();
  const r = applySpecPatch(before, [
    { op: "replace", path: "/resources/0/fields/0/name", value: "subject" },
    { op: "remove", path: "/resources/Nope" },
  ]);
  assert.match(refused(r), /ops\[1\] remove \/resources\/Nope: .*nothing here is named "Nope".*Ticket, Comment/);
  assert.equal(before.resources[0]!.fields[0]!.name, "title", "the input is never changed");
});

test("refusals name the operation and suggest a near name", () => {
  assert.match(refused(applySpecPatch(helpdesk(), [{ op: "remove", path: "/resources/ticket" }])), /did you mean "Ticket"/);
  assert.match(refused(applySpecPatch(helpdesk(), [{ op: "add", path: "/resources/Ticket/fields/-", value: { name: "title", type: "string" } }])), /already an element named "title"/);
  assert.match(refused(applySpecPatch(helpdesk(), [{ op: "replace", path: "/resources/Ticket/nope/x", value: 1 }])), /no "nope" here/);
  assert.match(refused(applySpecPatch(helpdesk(), [{ op: "test", path: "/resources/Ticket/path", value: "x" }])), /is "tickets", not "x"/);
  assert.match(refused(applySpecPatch(helpdesk(), [{ op: "frob", path: "/x" }])), /op must be one of/);
  assert.match(refused(applySpecPatch(helpdesk(), [])), /non-empty/);
});

test("move and copy take a from path, by name too", () => {
  const s = ok(applySpecPatch(helpdesk(), [{ op: "copy", from: "/resources/Ticket/fields/rate", path: "/resources/Comment/fields/-" }]));
  assert.ok(s.resources.find((r) => r.name === "Comment")!.fields.some((f) => f.name === "rate"));
  assert.match(refused(applySpecPatch(helpdesk(), [{ op: "move", from: "/resources/Ticket", path: "/resources/Ticket/fields/-" }])), /into itself/);
});

test("specDiff names what changed by name, and nothing else", () => {
  const before = helpdesk();
  const after = ok(applySpecPatch(before, [
    { op: "replace", path: "/resources/Ticket/fields/priority/default", value: "high" },
    { op: "remove", path: "/resources/Ticket/permissions/actions/escalate" },
    { op: "add", path: "/resources/-", value: { name: "Tag", path: "tags", fields: [{ name: "label", type: "string" }], refs: [], operations: ["create", "list"], filters: [], counters: [] } },
  ]));
  assert.deepEqual(specDiff(before, after), ["~ /resources/Ticket/fields/priority/default", "- /resources/Ticket/permissions/actions/escalate", "+ /resources/Tag"]);
  assert.deepEqual(specDiff(before, before), []);
});

test("editSpec validates the result as build does: a patch that breaks a rule is refused with the validator's line", () => {
  const bad = editSpec(helpdesk(), { ops: [{ op: "replace", path: "/resources/Ticket/stateMachine/transitions/close/to", value: "archived" }] });
  assert.match(refused(bad), /after the patch: .*transitions\[2\]\.to must be one state of status/);
  const good = editSpec(helpdesk(), { ops: [{ op: "add", path: "/resources/Ticket/stateMachine/transitions/-", value: { name: "cancel", from: ["open"], to: "closed" } }] });
  assert.ok("spec" in good);
  assert.deepEqual((good as { changes: string[] }).changes, ["+ /resources/Ticket/stateMachine/transitions/cancel"]);
});
