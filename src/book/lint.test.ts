// The lint rules (lint.ts): each has a spec that fires it and one that does not, and each points at a chapter that
// exists. Fixtures are valid specs (the validators accept them): lints only run on those.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { type ApiSpec, validateHouseSpec } from "../http/spec";
import { PYTHON_TARGET } from "../backend/targets";
import type { SpecFeature } from "../model/features";
import { buildApiModel } from "../model/api-model";
import { chapters } from "./chapters";
import { checkSpec } from "./index";
import { LINTS, runLints } from "./lint";
import { schemaKeyPaths } from "./keys";

const OPS = ["create", "list", "get", "update", "delete"];
const res = (name: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  name,
  path: `${name.toLowerCase()}s`,
  fields: [{ name: "name", type: "string" }],
  refs: [],
  operations: OPS,
  filters: [],
  counters: [],
  ...extra,
});
const one = (extra: Record<string, unknown> = {}, top: Record<string, unknown> = {}): ApiSpec => ({ resources: [res("Thing", extra)], ...top }) as unknown as ApiSpec;
const status = (values: string[] = ["open", "done"]): Record<string, unknown> => ({ name: "status", type: "string", values, default: values[0] });
const NO_SPECIAL = new Set([...schemaKeyPaths()].filter((k) => k !== "resources.title" && k !== "resources.hookSets" && k !== "resources.fields.maxLength"));
const withKeys = (...add: string[]): ReadonlySet<string> => new Set([...NO_SPECIAL, ...add]);

function lint(spec: ApiSpec, opts: { request?: string; keys?: ReadonlySet<string> } = {}): { code: string; path: string; message: string; fix?: string; see?: string; severity: string; did_you_mean?: string[] }[] {
  assert.deepEqual(validateHouseSpec(spec), [], "a lint fixture is a valid spec");
  return runLints({ spec, model: buildApiModel(spec), request: opts.request, keys: opts.keys ?? NO_SPECIAL });
}
const codes = (spec: ApiSpec, opts: { request?: string; keys?: ReadonlySet<string> } = {}): string[] => lint(spec, opts).map((i) => i.code);

type Case = { fire: ApiSpec; quiet: ApiSpec; request?: string; quietRequest?: string; fireKeys?: ReadonlySet<string>; quietKeys?: ReadonlySet<string> };

const parent = (extra: Record<string, unknown> = {}): Record<string, unknown> => res("Parent", { name: "Parent", ...extra });
const child = (refExtra: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  res("Child", { refs: [{ resource: "Parent", field: "parentId", onDelete: "restrict", ...refExtra }], ...extra });
const two = (p: Record<string, unknown>, c: Record<string, unknown>, top: Record<string, unknown> = {}): ApiSpec => ({ resources: [p, c], ...top }) as unknown as ApiSpec;
const sm = (guards?: unknown[], extraTransitions: unknown[] = []): Record<string, unknown> => ({
  fields: [{ name: "name", type: "string" }, status(["open", "done"])],
  stateMachine: { field: "status", transitions: [{ name: "finish", from: ["open"], to: "done", label: "Finish", ...(guards ? { guards } : {}) }, ...extraTransitions] },
});

const CASES: Record<string, Case> = {
  unknown_key: {
    fire: one({ fields: [{ name: "name", type: "string", required: true }] }),
    quiet: one({ fields: [{ name: "name", type: "string", optional: true }] }),
  },
  no_display_field: {
    fire: one({ fields: [{ name: "amount", type: "number", min: 0 }] }),
    quiet: one({ fields: [{ name: "reference", type: "string" }] }),
  },
  display_field_weak: {
    // A guessed title: no required field is name-like, so the first text field is taken, and a later (optional) one
    // looks like the name.
    fire: one({ fields: [{ name: "street", type: "string" }, { name: "fullName", type: "string", optional: true }] }),
    quiet: one({ fields: [{ name: "fullName", type: "string" }, { name: "street", type: "string" }] }),
  },
  inclusive_zero_bound: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "weightKg", type: "number", min: 0 }] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "weightKg", type: "number", min: 1 }, { name: "stock", type: "integer", min: 0 }] }),
    request: "A package's weight must be more than nothing.",
    quietRequest: "Stock may be 0.",
  },
  unbounded_number: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "unitPrice", type: "number" }] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "unitPrice", type: "number", min: 0 }, { name: "ratio", type: "number" }] }),
  },
  unbounded_text: {
    fire: one({ fields: [{ name: "title", type: "string" }] }),
    quiet: one({ fields: [{ name: "title", type: "string" }] }),
    fireKeys: withKeys("resources.fields.maxLength"),
    quietKeys: NO_SPECIAL,
  },
  long_text_by_meaning: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "details", type: "string" }] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "notes", type: "string" }] }),
  },
  date_without_format: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "pickupDate", type: "string" }] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "pickupDate", type: "string", format: "date" }] }),
  },
  email_without_format: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "contactEmail", type: "string" }] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "contactEmail", type: "string", format: "email" }] }),
  },
  money_as_number: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "price", type: "number", min: 0 }] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "price", type: "money", currency: "EUR", min: 0 }, { name: "ratio", type: "number" }] }),
  },
  datetime_as_string: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "startsAt", type: "string" }] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "startsAt", type: "datetime" }] }),
  },
  url_as_string: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "website", type: "string" }] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "website", type: "url" }] }),
  },
  status_field_without_machine: {
    fire: one({ fields: [{ name: "name", type: "string" }, status()] }),
    quiet: one(sm()),
  },
  unreachable_state: {
    fire: one({ fields: [{ name: "name", type: "string" }, status(["open", "done", "lost"])], stateMachine: { field: "status", transitions: [{ name: "finish", from: ["open"], to: "done", label: "Finish" }] } }),
    quiet: one(sm()),
  },
  transition_label_missing: {
    fire: one({ ...sm(undefined, []), stateMachine: { field: "status", transitions: [{ name: "mark-as-done", from: ["open"], to: "done" }] } }),
    quiet: one({ ...sm(), stateMachine: { field: "status", transitions: [{ name: "mark-paid", from: ["open"], to: "done" }] } }),
  },
  guard_message_missing: {
    fire: two(parent(sm([{ children: "Child", min: 1 }])), child()),
    quiet: two(parent(sm([{ children: "Child", min: 1, message: "Add a child first." }])), child()),
  },
  cascade_unannounced: {
    fire: two(parent(), child({ onDelete: "cascade" })),
    quiet: two(parent(), child({ onDelete: "restrict" })),
    fireKeys: NO_SPECIAL,
  },
  ref_parent_unlisted: {
    fire: two(parent({ operations: ["create", "get"] }), child()),
    quiet: two(parent(), child()),
  },
  filter_free_text: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "owner", type: "string" }], filters: ["owner"] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, status()], filters: ["status"] }),
  },
  filter_exact_ordered: {
    fire: one({ fields: [{ name: "name", type: "string" }, { name: "price", type: "number" }], filters: ["price"] }),
    quiet: one({ fields: [{ name: "name", type: "string" }, { name: "price", type: "number" }], filters: [{ field: "price", match: "range" }] }),
  },
  link_not_filtered: {
    fire: two(parent(), child({}, { links: [{ resource: "Parent", field: "parentIds" }], refs: [] }) as never),
    quiet: two(parent(), child({}, { links: [{ resource: "Parent", field: "parentIds" }], refs: [], filters: ["parentIds"] }) as never),
  },
  writes_open_with_auth: {
    fire: one({}, { auth: { roles: [] } }),
    quiet: one({ permissions: { create: ["user"], update: ["user"], delete: ["user"] } }, { auth: { roles: [] } }),
  },
  role_unused: {
    fire: one({ permissions: { create: ["user"], update: ["user"], delete: ["user"] } }, { auth: { roles: ["manager"] } }),
    quiet: one({ permissions: { create: ["user"], update: ["user"], delete: ["manager"] } }, { auth: { roles: ["manager"] } }),
  },
  workspace_writes_open: {
    fire: one({}, { auth: { roles: [], providers: ["password"], workspaces: true } }),
    quiet: one({ permissions: { delete: ["admin"] } }, { auth: { roles: [], providers: ["password"], workspaces: true } }),
  },
  transition_rule_implicit: {
    fire: one({ ...sm(), permissions: { create: ["user"], delete: ["user"] } }, { auth: { roles: [] } }),
    quiet: one({ ...sm(), permissions: { create: ["user"], delete: ["user"], actions: { finish: ["user"] } } }, { auth: { roles: [] } }),
  },
  hook_overrides_default: {
    fire: one({ ...sm(), hooks: ["beforeCreate"] }),
    quiet: one({ ...sm(), hooks: ["afterCreate"] }),
    fireKeys: NO_SPECIAL,
    quietKeys: NO_SPECIAL,
  },
  hook_does_what_a_key_does: {
    fire: one({ hooks: ["beforeCreate"] }),
    quiet: one({ hooks: ["beforeCreate"] }),
    request: "Every night, overdue things must be closed.",
    quietRequest: "Things have a name.",
  },
  rule_in_words_not_in_spec: {
    fire: one({}),
    quiet: one({}),
    request: "Two bookings must never overlap for the same room.",
    quietRequest: "Things have a name.",
  },
  request_style_ignored: {
    fire: one(),
    quiet: one({}, { ui: { kit: "mui" } }),
    request: "Use Material UI for the look.",
  },
  too_many_columns: {
    fire: one({ fields: Array.from({ length: 11 }, (_, i) => ({ name: i ? `field${"abcdefghij"[i - 1]}` : "name", type: "string" })) }),
    quiet: one({ fields: Array.from({ length: 5 }, (_, i) => ({ name: i ? `field${"abcdefghij"[i - 1]}` : "name", type: "string" })) }),
  },
  board_state_count: {
    fire: one({ ...sm(), ui: { view: "board" } }),
    quiet: one({
      fields: [{ name: "name", type: "string" }, status(["new", "doing", "done"])],
      stateMachine: { field: "status", transitions: [{ name: "start", from: ["new"], to: "doing", label: "Start" }, { name: "finish", from: ["doing"], to: "done", label: "Finish" }] },
      ui: { view: "board" },
    }),
  },
  topbar_many_links: {
    fire: { resources: ["Alpha", "Beta", "Gamma", "Delta", "Epsilon"].map((n) => res(n)), ui: { layout: "topbar" } } as unknown as ApiSpec,
    quiet: one({}, { ui: { layout: "topbar" } }),
  },
  request_layout_ignored: {
    fire: one(sm()),
    quiet: one({ ...sm(), ui: { view: "board" } }),
    request: "Show the things as a board.",
  },
  no_checks_for_rules: {
    fire: one({ hooks: ["beforeCreate"] }),
    quiet: one({}),
  },
};

test("every lint rule has a firing and a non-firing fixture", () => {
  assert.deepEqual(Object.keys(CASES).sort(), LINTS.map((l) => l.code).sort());
});

for (const lintDef of LINTS) {
  test(`lint ${lintDef.code}: fires on its fixture, stays quiet on the other`, () => {
    const c = CASES[lintDef.code]!;
    const fired = lint(c.fire, { request: c.request, keys: c.fireKeys }).filter((i) => i.code === lintDef.code);
    assert.ok(fired.length > 0, `${lintDef.code} should fire`);
    for (const i of fired) {
      assert.equal(i.severity, lintDef.severity);
      assert.equal(i.see, lintDef.see);
      assert.ok(i.fix && i.message, "a lint carries a message and a fix");
    }
    const quiet = lint(c.quiet, { request: c.quietRequest ?? c.request, keys: c.quietKeys }).filter((i) => i.code === lintDef.code);
    assert.deepEqual(quiet, [], `${lintDef.code} should not fire on its quiet fixture`);
  });
}

test("every lint's chapter exists, and a rule that reads the request is quiet without one", () => {
  for (const l of LINTS) assert.ok(chapters().has(l.see), `${l.code} -> ${l.see} is not a chapter`);
  // inclusive_zero_bound also fires on a name that can never be 0, so it has its own test below.
  for (const l of LINTS.filter((x) => x.request && x.code !== "inclusive_zero_bound")) {
    const c = CASES[l.code]!;
    assert.deepEqual(lint(c.fire).filter((i) => i.code === l.code), [], `${l.code} must say nothing without the request`);
  }
});

test("a rule about a key another package adds waits for it, and one the feature makes moot is retired", () => {
  const unbounded = CASES.unbounded_text!;
  assert.ok(!codes(unbounded.fire, { keys: NO_SPECIAL }).includes("unbounded_text"));
  assert.ok(codes(unbounded.fire, { keys: withKeys("resources.fields.maxLength") }).includes("unbounded_text"));
  const cascade = CASES.cascade_unannounced!;
  assert.ok(codes(cascade.fire, { keys: NO_SPECIAL }).includes("cascade_unannounced"));
  assert.ok(!codes(cascade.fire, { keys: withKeys("resources.title") }).includes("cascade_unannounced"));
  const hook = CASES.hook_overrides_default!;
  assert.ok(codes(hook.fire, { keys: NO_SPECIAL }).includes("hook_overrides_default"));
  assert.ok(!codes(hook.fire, { keys: withKeys("resources.hookSets") }).includes("hook_overrides_default"));
});

test("unknown_key names the key, suggests the near one and never blocks", async () => {
  const spec = one({ fields: [{ name: "name", type: "string", requird: true, required: true, maxLen: 3 }], sorts: { field: "name" } });
  const r = await checkSpec(spec);
  assert.equal(r.ok, true);
  const keys = r.warnings.filter((w) => w.code === "unknown_key");
  assert.deepEqual(keys.map((k) => k.path).sort(), ["resources[0].fields[0].maxLen", "resources[0].fields[0].requird", "resources[0].fields[0].required", "resources[0].sorts"]);
  assert.match(keys.find((k) => k.path.endsWith(".required"))!.fix!, /optional/);
  assert.deepEqual(keys.find((k) => k.path.endsWith("sorts"))!.did_you_mean, ["sort"]);
  assert.equal(keys.every((k) => k.severity === "warning"), true);
});

test("warnings come before notes, lints run only on a spec without errors, and checkSpec's shape holds", async () => {
  const bad = await checkSpec({ resources: [res("Thing", { operations: ["list"] })] });
  assert.equal(bad.ok, false);
  assert.deepEqual([bad.warnings, bad.info], [[], []]);
  const spec = one({ fields: [{ name: "summary", type: "string" }], hooks: ["beforeCreate"] });
  const r = await checkSpec(spec);
  assert.equal(r.ok, true);
  assert.ok(r.warnings.length >= 1 && r.info.length >= 1);
  assert.ok(r.warnings.every((i) => i.severity === "warning") && r.info.every((i) => i.severity === "info"));
  for (const i of [...r.warnings, ...r.info]) assert.deepEqual(Object.keys(i).filter((k) => !["did_you_mean"].includes(k)).sort(), ["code", "fix", "message", "path", "see", "severity"]);
});

test("a backend that lacks a feature is refused by checkSpec with the build's message and a code", async () => {
  // Both backends render every feature now, so the refusal is shown on Python with `auth` taken from what it renders.
  const supports = PYTHON_TARGET.supports as Set<SpecFeature>;
  supports.delete("auth");
  try {
    const r = await checkSpec(one({}, { auth: { roles: [] } }), { backend: "python" });
    assert.equal(r.ok, false);
    assert.equal(r.errors[0]!.code, "backend_unsupported_feature");
    assert.equal(r.errors[0]!.see, "backends");
    assert.ok((await checkSpec(one({}, { auth: { roles: [] } }), { backend: "typescript" })).ok, "TypeScript renders it");
  } finally {
    supports.add("auth");
  }
  assert.ok((await checkSpec(one({}, { auth: { roles: [] } }), { backend: "python" })).ok, "and so does Python");
  assert.equal((await checkSpec(one(), { backend: "cobol" })).errors[0]!.code, "backend_unknown");
});

test("checks are validated with the stepper when one is given, and their problems come back with codes", async () => {
  const spec = one({}, { checks: [{ name: "walk", description: "d", steps: [{ action: "nope", description: "x" }] }] });
  const without = await checkSpec(spec);
  assert.equal(without.ok, true);
  assert.equal(without.info.find((i) => i.code === "checks_not_validated")?.see, "checks");
  const fake = async () => ({
    reports: [{ errors: [{ code: "unknown_action", path: "steps[0]", message: 'no block "nope"', fix: "take a listed block", see: "rules" }] }],
  });
  const withStepper = await checkSpec(spec, { validateWorkflows: fake as never });
  assert.equal(withStepper.ok, false);
  assert.equal(withStepper.errors[0]!.code, "unknown_action");
  assert.equal(withStepper.errors[0]!.path, "checks[0]");
});

test("inclusive_zero_bound reads the request only for a name that could be 0", () => {
  const spec = one({ fields: [{ name: "name", type: "string" }, { name: "rating", type: "integer", min: 0 }] });
  assert.ok(!codes(spec).includes("inclusive_zero_bound"), "without the request a rating of 0 is fine");
  assert.ok(codes(spec, { request: "Give each rating a positive number." }).includes("inclusive_zero_bound"), "the request says positive");
  assert.ok(!codes(spec, { request: "Ratings run from 0 to 5." }).includes("inclusive_zero_bound"));
});
