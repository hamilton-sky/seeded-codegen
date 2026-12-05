// The issue registry (issues.ts): every message a validator, the build or the gate can print has a code, found by
// reading the validators' own sources, so a new message with no row fails here instead of reaching a user as spec_invalid.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkSpec } from "./index";
import { classify, GATE_STEPS, ISSUES, issueLine, pathOf } from "./issues";

const SRC = join(__dirname, "..", "..", "src");
const read = (rel: string): string => readFileSync(join(SRC, rel), "utf8");

type Part = string | { expr: string };

/** The template literal starting at `start` (a backtick): its literal text and each `${expr}`, with the end offset. */
function template(src: string, start: number): { parts: Part[]; end: number } {
  let i = start + 1;
  const parts: Part[] = [];
  let text = "";
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === "\\") {
      text += src[i + 1] ?? "";
      i += 2;
    } else if (ch === "`") {
      parts.push(text);
      return { parts, end: i + 1 };
    } else if (ch === "$" && src[i + 1] === "{") {
      let depth = 1;
      const from = (i += 2);
      while (i < src.length && depth > 0) {
        if (src[i] === "`") i = template(src, i).end;
        else {
          if (src[i] === "{") depth++;
          if (src[i] === "}") depth--;
          i++;
        }
      }
      parts.push(text, { expr: src.slice(from, i - 1).trim() });
      text = "";
    } else {
      text += ch;
      i++;
    }
  }
  throw new Error("unterminated template");
}

/** The prefixes the validators' `at` variables take, so a template that starts with one reads like a real message. */
const AT_VALUES = [
  "Order.stateMachine", "Order.total", "Order.refs orderId.whileParent", "Order.computed[0]", "Order.aggregates[0]", "Order.permissions", "Order.permissions.update",
  "Order.permissions.actions.approve", "jobs[0]", "jobs[0].transition", "webhooks[0]", "Order.stateMachine.transitions[0]", "Order.stateMachine.transitions[0].guards[0]", "Order.owner", "checks[0]", 'checks[0] "walk"',
];
const isAt = (expr: string): boolean => /^(at|tat|gat)$/.test(expr);
const SOURCES: Record<string, string> = {
  "FIELD_NAME.source": "^[a-z][A-Za-z0-9]*$",
  "NAME.source": "^[a-z][a-z0-9-]*$",
  "ENV_NAME.source": "^[A-Z][A-Z0-9_]*$",
  "CHECK_NAME.source": "^[a-z][a-z0-9_]{0,40}$",
  "ACTION_NAME.source": "^[a-z][a-z0-9-]*$",
  'OPERATIONS.join(", ")': "create, read, update, delete",
  "MAX_CHECK_STEPS": "50",
};
/** A value for a `${expr}` that makes the message read like a real one. */
function plain(expr: string): string {
  if (SOURCES[expr] !== undefined) return SOURCES[expr]!;
  if (/^(i|j|ti|gi|ai)$/.test(expr) || /^first$/.test(expr)) return "0";
  if (expr === "k") return "min";
  if (/\.type$/.test(expr)) return "string";
  if (/\.length$|^refs\.length$/.test(expr)) return "2";
  if (/why$/.test(expr)) return '"x" is not a resource. Resources: x';
  if (expr === "f") return "the formula is empty";
  if (/JSON\.stringify/.test(expr)) return '"x"';
  return /name$|resource$/.test(expr) ? "Order" : "x";
}

/** The readings of a template as a message: one per `at` prefix when it has one, else one. */
function readings(parts: Part[], why = false): string[] {
  const hasAt = parts.some((p) => typeof p !== "string" && isAt(p.expr));
  const text = (at: string): string => parts.map((p) => (typeof p === "string" ? p : isAt(p.expr) ? at : plain(p.expr))).join("");
  // A returned fragment (the formula's syntax errors, a child's "why") is read inside the message that wraps it.
  const first = typeof parts[0] === "string" ? parts[0] : "";
  if (why) return [`Order.aggregates[0].children: ${text("")}.`];
  if (/^the formula/.test(first)) return [`Order.computed[0]: ${text("")}.`];
  return (hasAt ? AT_VALUES : [""]).map(text);
}

/** Every message template a validator source pushes or returns: `.push(\`...\`)`, `return [\`...\`]`, `why: \`...\``, `return \`the formula ...\``. */
function messages(rel: string): { readings: string[]; line: number }[] {
  const src = read(rel);
  const out: { readings: string[]; line: number }[] = [];
  for (const m of src.matchAll(/(?:\.push\(|return \[|why: |return |\? |=> )`/g)) {
    const start = m.index! + m[0].length - 1;
    const t = template(src, start);
    const line = src.slice(0, start).split("\n").length;
    const first = t.parts[0] as string;
    const sentence = t.parts.some((p) => typeof p === "string" && /\s/.test(p));
    // Only sentences: not SQL, a path or a code fragment.
    if (sentence && !/^(SELECT|CREATE|\/|\.\.)/.test(first) && (m[0].includes("push") || (m[0] === "=> `" && rel === "web/render.ts" && /choose another/.test(t.parts.filter((p) => typeof p === "string").join(""))) || m[0].startsWith("return [") || m[0].startsWith("why") || /^the formula/.test(first))) out.push({ readings: readings(t.parts, m[0].startsWith("why")), line });
  }
  return out;
}

const VALIDATOR_FILES = ["http/spec.ts", "http/business.ts", "http/validate-fields.ts", "http/validate-kinds.ts", "http/validate-hooks.ts", "http/validate-checks.ts", "http/ui-options.ts", "http/validate-layout.ts", "web/render.ts", "http/validate-files.ts", "http/validate-rules.ts", "http/validate-storage.ts", "http/icons.ts"];

test("every message a validator pushes is classified: no spec_invalid", () => {
  const unclassified: string[] = [];
  let n = 0;
  for (const rel of VALIDATOR_FILES) {
    for (const m of messages(rel)) {
      n++;
      if (m.readings.every((text) => classify(text).code === "spec_invalid")) unclassified.push(`${rel}:${m.line}: ${m.readings[0]}`);
    }
  }
  assert.ok(n > 120, `the scanner found only ${n} messages: it is not reading the sources`);
  assert.deepEqual(unclassified, [], `messages with no row in src/book/issues.ts:\n${unclassified.join("\n")}`);
});

test("the build's, capability and regeneration messages are classified", () => {
  const sources: [string, RegExp][] = [
    ["backend/pipeline.ts", /specFailure\(\[`([^`]*)`/g],
    ["web/vendor.ts", /error: `([^`]*)`/g],
  ];
  for (const [rel, re] of sources) {
    for (const m of read(rel).matchAll(re)) {
      const text = m[1]!.replace(/\$\{[^}]*\}/g, "X");
      if (/\s/.test(text) && !/^GATE/.test(text)) assert.notEqual(classify(text).code, "spec_invalid", `${rel}: ${text}`);
    }
  }
  assert.equal(classify("The TypeScript backend does not render auth yet (it renders aggregates): build this spec with --backend python, or take that out of the spec.").code, "backend_unsupported_feature");
  assert.equal(classify("The panel-frame-ui tarball /x has sha256 abc; expected def.").code, "vendor_tarball");
  assert.equal(classify("src/server/a.ts was edited since the last generation: pass --force to overwrite it, or list it in .codegen-keep").code, "regen_hand_edit");
  assert.equal(classify("src/a.ts exists and there is no .codegen-manifest.json, so this is a first generation into a used folder: remove it").code, "regen_first_generation");
  assert.equal(classify("checks: the spec has checks, which are written into the app's stepper site as workflows; build with --ui <name>, or leave checks out.").code, "checks_need_ui");
  assert.equal(classify("- src/web/a.tsx is a generated file and was edited by hand. Change the spec instead.").code, "layout_edited");
  assert.equal(classify("- src/web/a.tsx is a generated file and is missing. Generate again to restore it.").code, "layout_missing");
  assert.equal(classify("- a.ts is not generated, not a *.custom.ts file and not in .codegen-keep. Remove it").code, "layout_stray");
});

test("each gate step the targets run has a code, and each code is a step a target names", () => {
  const sources = ["backend/typescript-target.ts", "backend/python/target.ts", "backend/pipeline.ts"].map(read).join("\n");
  for (const g of GATE_STEPS) assert.ok(sources.includes(`"${g.step}"`) || sources.includes(`(${g.step})`), `gate step "${g.step}" is not in the targets any more`);
  const named = [...sources.matchAll(/\[\s*"([a-z][a-z() -]+)",\s*(?:"npm"|process\.execPath|venvPython|tsc)/g)].map((m) => m[1]!);
  for (const step of named) assert.ok(GATE_STEPS.some((g) => g.step === step), `gate step "${step}" has no code in GATE_STEPS`);
  assert.equal(classify("GATE FAILED (tsc):\nerror TS2322").code, "gate_tsc");
  assert.equal(classify("GATE FAILED (custom exports):\n- x").code, "gate_custom_exports");
  assert.equal(classify("GATE FAILED (something new):\nx").code, "gate_failed");
});

test("codes are unique, snake_case and have a fix and a chapter", () => {
  const seen = new Set<string>();
  for (const i of ISSUES) {
    assert.match(i.code, /^[a-z][a-z0-9_]*$/, i.code);
    assert.ok(!seen.has(i.code), `duplicate code ${i.code}`);
    seen.add(i.code);
    assert.ok(i.fix.length > 3, `${i.code} has no fix`);
    assert.ok(i.see.length > 0, `${i.code} has no chapter`);
  }
  for (const g of GATE_STEPS) assert.ok(!seen.has(g.code), `gate code ${g.code} repeats a validator code`);
});

test("the message text is kept exactly, and the path points into the spec", () => {
  const spec = {
    resources: [
      { name: "Order", path: "orders", fields: [{ name: "status", type: "string", values: ["a", "b"], default: "a" }], refs: [], operations: ["create"], filters: [], counters: [], stateMachine: { field: "status", transitions: [{ name: "go", from: ["a"], to: "c" }] } },
    ],
  };
  const issue = classify("Order.stateMachine.transitions[0].to must be one state of status (a, b).", spec);
  assert.equal(issue.code, "transition_to_unknown_state");
  assert.equal(issue.message, "Order.stateMachine.transitions[0].to must be one state of status (a, b).");
  assert.equal(issue.path, "resources[0].stateMachine.transitions[0].to");
  assert.equal(issue.see, "state-machines");
  assert.equal(classify("Order.status: default must be a string.", spec).path, "resources[0].fields[0]");
  assert.equal(classify("jobs[2].every must be a duration such as \"30s\", \"5m\", \"1h\" or \"1d\", from 1s to 7d.", spec).path, "jobs[2].every");
  assert.equal(classify("Order: operations must include \"create\".", spec).path, "resources[0]");
  assert.equal(pathOf(spec, "The spec is not valid JSON: x"), "");
  assert.equal(classify("Order.refs orderId.whileParent must be an object { states, operations? }.", { resources: [{ name: "Order", refs: [{ field: "orderId" }], fields: [] }] }).path, "resources[0].refs[0].whileParent");
  assert.match(issueLine(issue), /^- error resources\[0\]\.stateMachine\.transitions\[0\]\.to transition_to_unknown_state: .*; fix: .*; see book state-machines$/);
});

test("the stepper's own issue lines pass through with their code under the check's path", () => {
  const issue = classify(`checks[1] "walk": checks[1].steps[0] unknown_action: no block "nope"; fix: take a listed block; see book rules`);
  assert.equal(issue.code, "unknown_action");
  assert.equal(issue.path, "checks[1]");
  assert.equal(issue.see, "stepper:rules");
});

test("a real invalid spec gets codes, paths and fixes through checkSpec", async () => {
  const spec = {
    resources: [
      { name: "Ticket", path: "tickets", fields: [{ name: "title", type: "string", min: 1 }, { name: "title", type: "string" }], refs: [], operations: ["list"], filters: ["nope"], counters: [] },
    ],
  };
  const r = await checkSpec(spec);
  assert.equal(r.ok, false);
  const codes = r.errors.map((e) => e.code).sort();
  assert.deepEqual(codes, ["create_missing", "field_duplicate", "filter_unknown_field", "minmax_not_numeric"]);
  for (const e of r.errors) assert.ok(e.fix && e.see && e.path.startsWith("resources[0]"), JSON.stringify(e));
  assert.deepEqual(r.warnings, [], "lints run only on a spec with no errors");
  assert.equal((await checkSpec({ nothing: true })).errors[0]!.code, "spec_not_object");
});

test("no row is dead: every code is read off a message a validator pushes, or a build message listed here", () => {
  const hit = new Set<string>();
  for (const rel of VALIDATOR_FILES) for (const m of messages(rel)) for (const text of m.readings) hit.add(classify(text).code);
  // Messages built outside the validators: the build pipeline, regeneration, the layout check, the vendored tarball.
  const outside = ["spec_not_json", "backend_unsupported_feature", "vendor_tarball", "regen_hand_edit", "regen_first_generation", "regen_unlisted_file", "regen_manifest_bad", "layout_edited", "layout_missing", "layout_stray", "checks_need_ui"];
  const dead = ISSUES.map((i) => i.code).filter((c) => !hit.has(c) && !outside.includes(c));
  assert.deepEqual(dead, [], "these rows match no message in the validators' sources (a renamed message, or a typo in the pattern)");
  for (const c of outside) assert.ok(ISSUES.some((i) => i.code === c), c);
});
