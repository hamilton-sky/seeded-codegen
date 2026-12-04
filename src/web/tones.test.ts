import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildApiModel } from "../model/api-model";
import type { ApiSpec } from "../http/spec";
import { toneOf, tonesFor } from "./tones";

test("a status value is badged by its name: done, paid, approved and active are good news", () => {
  for (const v of ["done", "paid", "approved", "active", "Completed"]) assert.equal(toneOf(v), "success", v);
});

test("cancelled, rejected, failed and lost are bad news; overdue, blocked and on hold are warnings", () => {
  for (const v of ["cancelled", "rejected", "failed", "lost", "Payment failed"]) assert.equal(toneOf(v), "danger", v);
  for (const v of ["overdue", "blocked", "on-hold", "on hold", "on_hold"]) assert.equal(toneOf(v), "warning", v);
});

test("a state that is neither is info (new, draft, planned) or neutral when the name says nothing", () => {
  for (const v of ["new", "draft", "planned", "in-transit"]) assert.equal(toneOf(v), "info", v);
  for (const v of ["gold", "q3", "misc"]) assert.equal(toneOf(v), "neutral", v);
});

test("a word is matched whole: 'abandoned' is not 'done'", () => {
  assert.equal(toneOf("abandoned"), "neutral");
  assert.equal(toneOf("undone"), "neutral");
});

const spec = (field: Record<string, unknown>, sm?: Record<string, unknown>): ApiSpec =>
  ({
    resources: [
      {
        name: "Job", path: "jobs",
        fields: [{ name: "name", type: "string" }, { name: "status", type: "string", values: ["new", "done", "stuck"], default: "new", ...field }],
        refs: [], operations: ["create", "list", "get"], filters: [], counters: [],
        ...(sm ? { stateMachine: { field: "status", transitions: [{ name: "finish", from: ["new"], to: "done" }], ...sm } } : {}),
      },
    ],
  }) as unknown as ApiSpec;

test("the spec's tones win, the name decides the rest; a state machine's tones apply to its state field", () => {
  const field = (m: ReturnType<typeof buildApiModel>) => [...m.resources[0]!.allFields, ...m.resources[0]!.serverFields].find((f) => f.name === "status")!;
  const own = buildApiModel(spec({ tones: { stuck: "danger", done: "info" } }));
  assert.deepEqual(tonesFor(own.resources[0]!, field(own)), { new: "info", done: "info", stuck: "danger" });
  const viaSm = buildApiModel(spec({}, { tones: { stuck: "warning" } }));
  assert.deepEqual(tonesFor(viaSm.resources[0]!, field(viaSm)), { new: "info", done: "success", stuck: "warning" });
  const plain = buildApiModel(spec({}));
  assert.equal(tonesFor(plain.resources[0]!, plain.resources[0]!.allFields[0]!), undefined, "a field with no values has no tones");
});
