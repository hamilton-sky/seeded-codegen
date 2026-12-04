// The drift tests of the book (book-design § 5.1): what a chapter says is held to what the generator does, so the book
// cannot describe a spec the validators refuse, a key the schema lacks or a chapter that is not there.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderBackend } from "../backend/render";
import { render, validate, type BuildArgs } from "../backend/pipeline";
import { TARGETS, TYPESCRIPT_TARGET } from "../backend/targets";
import { applySpecPatch } from "../http/patch";
import { type ApiSpec, HOUSE_SPEC_JSON_SCHEMA, specShapeErrors, validateHouseSpec } from "../http/spec";
import { buildApiModel } from "../model/api-model";
import { KIT_IDS, THEME_IDS } from "../http/ui-options";
import { SPEC_FEATURES } from "../model/features";
import * as messages from "../model/messages";
import { KITS } from "../web/kits";
import { THEMES } from "../web/themes";
import { CHAPTER_DIR, chapterList, chapters, parseChapter, RECIPE_DIR, recipes, tokenCount } from "./chapters";
import { book, chapterIds, checkSpec, classify, findTopic, promptPack, resolve } from "./index";
import { GATE_STEPS, ISSUES } from "./issues";
import { KEY_DOCS, pathsForKey, schemaKeyRows } from "./keys";
import { activeLints, LINTS } from "./lint";

const repo = join(__dirname, "..", "..");

/** The chapters the book must have (the contents table covers each). */
const REQUIRED = [
  "start-here", "resources", "fields", "field-types", "limits", "relations", "state-machines", "computed", "permissions", "jobs-webhooks",
  "hooks", "style", "layout", "copy", "checks", "recipes", "mistakes", "errors", "backends", "patches", "glossary", "business-rules",
];

/** Every ```spec, ```spec-bad expect=<code> and ```patch fence of a markdown text, in order. */
function fences(text: string): { kind: "spec" | "spec-bad" | "patch"; expect?: string; body: string }[] {
  return [...text.matchAll(/```(spec-bad expect=([a-z_]+)|spec|patch)\n([\s\S]*?)```/g)].map((m) => ({
    kind: m[1]!.startsWith("spec-bad") ? "spec-bad" : (m[1] as "spec" | "patch"),
    expect: m[2],
    body: m[3]!,
  }));
}

const served = (): { id: string; text: string }[] => chapterIds().map((id) => ({ id, text: book(id) }));

// ---------- 1. every spec example is a spec the generator accepts ----------

test("every fenced spec block in the book validates; spec-bad blocks produce exactly their code; patch blocks apply", async () => {
  let specs = 0;
  let bad = 0;
  let patches = 0;
  for (const { id, text } of served()) {
    let last: unknown;
    for (const f of fences(text)) {
      const value = JSON.parse(f.body) as unknown;
      if (f.kind === "spec") {
        specs++;
        assert.deepEqual([...specShapeErrors(value), ...validateHouseSpec(value as ApiSpec)], [], `a spec block of ${id} is refused`);
        last = value;
      } else if (f.kind === "spec-bad") {
        bad++;
        const r = await checkSpec(value);
        assert.deepEqual(r.errors.map((e) => e.code), [f.expect], `the spec-bad block of ${id} should produce exactly ${f.expect}`);
      } else {
        patches++;
        assert.ok(last, `a patch block of ${id} follows a spec block`);
        const applied = applySpecPatch(last as ApiSpec, value);
        assert.ok(!("errors" in applied), `the patch block of ${id} is refused: ${JSON.stringify("errors" in applied ? applied.errors : "")}`);
        assert.deepEqual(validateHouseSpec((applied as { spec: ApiSpec }).spec), [], `a patched spec of ${id} is refused`);
      }
    }
  }
  assert.ok(specs >= 12 && bad >= 1 && patches >= 1, `found ${specs} spec, ${bad} spec-bad and ${patches} patch blocks`);
});

// ---------- 2. recipes ----------

test("there are ten recipes; each has numbered steps, a pitfall line, a finished spec that validates, lints clean and renders with its UI", async () => {
  const all = [...recipes().values()];
  assert.equal(all.length, 10);
  const files = readdirSync(RECIPE_DIR).sort();
  assert.equal(files.length, 20, "a recipe is an .md and a .spec.json");
  for (const r of all) {
    assert.ok(r.title && r.use_when && r.triggers.length > 2 && r.keys.length, `${r.id} front matter`);
    assert.match(r.body, /^1\. /m, `${r.id} has numbered steps`);
    assert.match(r.body, /\*\*Pitfall:\*\*/, `${r.id} ends with a pitfall`);
    assert.ok(r.spec !== undefined, `${r.id} has a finished spec`);
    const result = await checkSpec(r.spec);
    assert.deepEqual(result.errors, [], `${r.id} spec errors`);
    assert.deepEqual(result.warnings.map((w) => `${w.code} ${w.path}: ${w.message}`), [], `${r.id} must lint with no warnings`);
    const args: BuildArgs = { specPath: "", outDir: "", ui: "app", target: TYPESCRIPT_TARGET, force: false };
    const v = validate(r.spec, args);
    assert.ok(v.ok, `${r.id} does not validate for a build with --ui: ${JSON.stringify(v)}`);
    if (v.ok) assert.ok(render(v.value.spec, v.value.model, args).ok, `${r.id} does not render`);
    for (const m of r.body.matchAll(/`book ([a-z0-9/_-]+)/g)) assert.ok(resolve(m[1]!), `${r.id} says book ${m[1]}`);
  }
});

// ---------- 3. keys ----------

test("every key of the house schema has a doc and a chapter that exists; every doc names a key the schema has or one a package adds", () => {
  const rows = schemaKeyRows();
  assert.ok(rows.length > 90);
  for (const r of rows) {
    assert.ok(r.doc && r.chapter, `the schema key ${r.path} has no entry in KEY_DOCS (src/book/keys.ts)`);
    assert.ok(chapters().has(r.chapter), `${r.path} -> ${r.chapter} is not a chapter`);
  }
  const paths = new Set(rows.map((r) => r.path));
  for (const p of Object.keys(KEY_DOCS)) assert.ok(paths.has(p), `KEY_DOCS names ${p}, which is not in the schema`);
  for (const [p, d] of Object.entries(KEY_DOCS)) assert.ok(chapters().has(d.chapter), `${p} -> ${d.chapter}`);
  assert.equal(new Set(rows.map((r) => r.path)).size, rows.length, "a key path appears once");
});

test("every key a chapter's front matter lists exists in the schema (or is documented for a package that adds it)", () => {
  for (const ch of chapterList()) {
    for (const k of ch.keys) assert.ok(pathsForKey(k).length > 0, `${ch.id} lists the key "${k}", which no schema path ends in`);
    for (const r of ch.related) assert.ok(chapters().has(r), `${ch.id} is related to ${r}, which is not a chapter`);
  }
});

test("a bare key name opens its chapter", () => {
  assert.match(book("whileParent"), /# key whileParent[\s\S]*# Relations/);
  assert.match(book("guards"), /# State machines/);
  assert.match(book("resources.fields.min"), /`resources.fields.min`/);
});

// ---------- 4. chapters: shape, budget, links ----------

test("the contents table covers every required chapter, in the stepper-style columns", () => {
  const root = book();
  assert.match(root, /\| id \| Chapter \| Read it when \| Spec keys \|/);
  for (const id of REQUIRED) assert.ok(root.includes(`| \`${id}\` |`), `the root page lacks ${id}`);
  assert.match(root, /## Your generator now/);
  assert.match(root, /## The five rules/);
  assert.match(root, /## Most used recipes/);
  assert.match(root, new RegExp(`schema ${/[0-9a-f]{8}/.source}`));
  assert.equal(chapterIds().filter((id) => id.startsWith("recipe/")).length, 10);
});

test("data chapters keep the template's headings in order", () => {
  const ORDER = ["What it is", "When to use", "Spec example", "Keys", "What it generates", "Pitfalls", "Related"];
  const data = ["resources", "fields", "field-types", "relations", "state-machines", "computed", "permissions", "jobs-webhooks", "checks", "style", "patches"];
  for (const id of data) {
    const headings = [...book(id).matchAll(/^## (.+)$/gm)].map((m) => m[1]!).filter((h) => ORDER.includes(h));
    for (const required of ["What it is", "When to use", "Pitfalls", "Related"]) assert.ok(headings.includes(required), `${id} lacks "${required}"`);
    const idx = headings.map((h) => ORDER.indexOf(h));
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b), `${id}'s headings are out of order: ${headings.join(", ")}`);
    if (id !== "patches") assert.ok(headings.includes("Spec example") || id === "style" || id === "checks", `${id} has no spec example`);
  }
});

test("each chapter stays inside its token budget (10% over at most)", () => {
  for (const ch of chapterList()) {
    const text = book(ch.id);
    if (ch.tokens !== undefined) assert.ok(tokenCount(text) <= ch.tokens * 1.1, `${ch.id} is ${tokenCount(text)} tokens; its front matter allows ${ch.tokens}`);
    // The generated reference chapters (every code, every key) are read on demand and never ride in a prompt pack.
    assert.ok(tokenCount(text) <= (["errors", "keys"].includes(ch.id) ? 10000 : 3500), `${ch.id} is ${tokenCount(text)} tokens`);
  }
  assert.ok(tokenCount(book()) <= 2600, `the root page is ${tokenCount(book())} tokens`);
});

test("every `book <id>` a chapter or message points at resolves, and so does every see of a code", () => {
  for (const { id, text } of served()) {
    for (const m of text.matchAll(/(?:`|\()book ([A-Za-z][A-Za-z0-9/_-]*)/g)) {
      if (["start", "of", "to"].includes(m[1]!)) continue;
      assert.ok(resolve(m[1]!), `${id}: "book ${m[1]}" opens nothing`);
    }
  }
  for (const i of ISSUES) assert.ok(chapters().has(i.see), `${i.code} -> ${i.see}`);
  for (const l of LINTS) assert.ok(chapters().has(l.see), `${l.code} -> ${l.see}`);
  for (const [i, text] of [["a", book("transition_to_unknown_state")], ["b", book("unknown_key")], ["c", book("gate_tsc")]] as const) assert.ok(!/Not found/.test(text), i);
});

test("book() is deterministic and never throws", () => {
  for (const id of chapterIds()) assert.equal(book(id), book(id), id);
  const nf = book("whileparnt");
  assert.match(nf, /^# Not found: whileparnt/);
  assert.match(nf, /Did you mean/);
  assert.match(book("custom-code"), /# Hooks/);
  assert.equal(book("custom-code"), book("hooks"));
  assert.equal(book("contents"), book());
  assert.match(book("recipe/owner-only"), /# Recipe: Each user sees only their own rows[\s\S]*## The finished spec/);
  assert.match(book("stepper:rules"), /stepper's own book/);
  assert.doesNotThrow(() => book(undefined as unknown as string));
  assert.doesNotThrow(() => book("  "));
});

test("a chapter file's front matter and its text are what is served", () => {
  const ch = parseChapter("limits", "---\nid: limits\norder: 41\ntitle: Limits, in full\nread_when: you bound a number\nkeys: [min, max]\ntriggers: [at least]\nrelated: [fields]\n---\n# Limits, in full\n\nBody.\n");
  assert.equal(ch.title, "Limits, in full");
  assert.equal(ch.order, 41);
  assert.deepEqual(ch.keys, ["min", "max"]);
  assert.equal(ch.kind, "hand");
  assert.match(ch.body, /^# Limits, in full/);
  const bare = parseChapter("copy", "# Copy\n\nNo front matter.");
  assert.equal(bare.title, "copy", "missing front matter falls back to the id");
  assert.ok(CHAPTER_DIR.endsWith("book/chapters"));
});

// ---------- 5. generated chapters follow the code ----------

test("the field-types chapter's message texts are the ones the generated server really sends", () => {
  const spec = {
    resources: [
      { name: "T", path: "ts", fields: [{ name: "a", type: "string", format: "email" }, { name: "b", type: "string", format: "date" }, { name: "c", type: "string", values: ["x", "y"] }, { name: "d", type: "number" }, { name: "e", type: "integer" }, { name: "f", type: "boolean" }, { name: "g", type: "string" }], refs: [], operations: ["create"], filters: [], counters: [] },
    ],
  } as unknown as ApiSpec;
  const zod = [...renderBackend(buildApiModel(spec))].filter(([p]) => /shared\/t\.ts$/.test(p)).map(([, t]) => t).join("\n");
  const chapter = book("field-types");
  // The chapter prints each message with `<Label>` for the field's label; the server says the same with the real one.
  const at = (label: string, type: "string" | "number" | "integer" | "boolean") => ({ name: label, label, type });
  const said: [string, string][] = [
    [messages.email(at("<Label>", "string")), messages.email(at("A", "string"))],
    [messages.date(at("<Label>", "string")), messages.date(at("B", "string"))],
    [messages.oneOf(at("<Label>", "string"), ["a", "b"]), messages.oneOf(at("C", "string"), ["x", "y"])],
    [messages.wrongType(at("<Label>", "number")), messages.wrongType(at("D", "number"))],
    [messages.wrongType(at("<Label>", "integer")), messages.wrongType(at("E", "integer"))],
    [messages.wrongType(at("<Label>", "boolean")), messages.wrongType(at("F", "boolean"))],
    [messages.wrongType(at("<Label>", "string")), messages.wrongType(at("G", "string"))],
  ];
  for (const [phrase, sent] of said) {
    assert.ok(chapter.includes(phrase), `the chapter lacks "${phrase}"`);
    assert.ok(zod.includes(sent.replace(/^[A-G] /, "")), `the generated server never says "${sent}"`);
  }
  assert.ok(chapter.includes("Enter a <label>"), "the chapter lacks the required message");
  assert.ok(zod.includes("Enter a"), "the generated server never says \"Enter a …\"");
  assert.ok(/-2,147,483,648/.test(chapter));
});

test("the style, backends, errors, mistakes and keys chapters list what the code has", () => {
  const style = book("style");
  for (const id of THEME_IDS) assert.ok(style.includes(`\`${id}\``), `theme ${id}`);
  for (const t of THEMES) assert.ok(style.includes(t.light.accent), `theme ${t.id} accent`);
  for (const id of KIT_IDS) assert.ok(style.includes(`\`${id}\``), `kit ${id}`);
  for (const [name, version] of Object.entries(KITS.mui.dependencies)) assert.ok(style.includes(`${name} ${version}`), `mui ${name}`);
  const backends = book("backends");
  for (const f of SPEC_FEATURES) {
    const row = backends.split("\n").find((l) => l.startsWith(`| \`${f}\` |`));
    assert.ok(row, `feature ${f}`);
    TARGETS.forEach((t, i) => assert.equal(row!.split("|")[i + 2]!.trim(), t.supports.has(f) ? "yes" : "no", `${f} on ${t.id}`));
  }
  const errors = book("errors");
  for (const i of ISSUES) assert.ok(errors.includes(`\`${i.code}\``), `errors lacks ${i.code}`);
  for (const g of GATE_STEPS) assert.ok(errors.includes(`\`${g.code}\``), `errors lacks ${g.code}`);
  const mistakes = book("mistakes");
  for (const l of activeLints()) assert.ok(mistakes.includes(`\`${l.code}\``), `mistakes lacks ${l.code}`);
  const keys = book("keys");
  for (const r of schemaKeyRows()) assert.ok(keys.includes(`\`${r.path.replace(/^resources\./, "")}\``), `keys lacks ${r.path}`);
  assert.equal(JSON.stringify(Object.keys((HOUSE_SPEC_JSON_SCHEMA as { properties: object }).properties).sort()), JSON.stringify(["audit", "auth", "checks", "jobs", "resources", "ui", "webhooks"].sort()));
});

// ---------- 6. findTopic and promptPack ----------

test("findTopic ranks a request sentence to the chapter that holds its key", () => {
  const top = (q: string): string => findTopic(q, 1)[0]?.id ?? "";
  assert.equal(top("only a manager can approve it"), "permissions");
  assert.equal(top("every night close the overdue ones"), "jobs-webhooks");
  assert.equal(top("a claim can be sent in, approved or rejected"), "state-machines");
  assert.equal(top("deleting an order deletes its lines"), "relations");
  assert.equal(top("the line total is quantity times the price"), "computed");
  assert.equal(top("use Material UI and a dark compact look"), "style");
  assert.equal(top("whileParent"), "relations");
  assert.equal(top("guard_message_missing"), "guard_message_missing");
  assert.equal(top("recipe/owner-only"), "recipe/owner-only");
  assert.deepEqual(findTopic("zzzz qqqq", 3), []);
  assert.ok(findTopic("each person sees only their own notes", 3).some((t) => t.id === "recipe/owner-only" || t.id === "permissions"));
});

test("promptPack: the root, start-here, fields and limits always; routed chapters and a recipe by the request; inside the budget", () => {
  const p = promptPack("Staff managers approve claims; a claim starts as a draft and is sent in. Make it dark and compact.");
  assert.deepEqual(p.chapters.slice(0, 4), ["contents", "start-here", "fields", "limits"]);
  for (const id of ["state-machines", "permissions", "style"]) assert.ok(p.chapters.includes(id), `routed ${id}: ${p.chapters.join(",")}`);
  assert.ok(p.chapters.filter((c) => !["contents", "start-here", "fields", "limits"].includes(c) && !c.startsWith("recipe/")).length <= 4);
  assert.equal(p.chapters.filter((c) => c.startsWith("recipe/")).length, 1);
  assert.ok(p.tokens <= 15_000, `${p.tokens} tokens`);
  assert.equal(p.tokens, tokenCount(p.text));
  assert.equal(promptPack("same request").text, promptPack("same request").text);
  const small = promptPack("Staff managers approve claims; a claim starts as a draft. Make it dark and compact.", { budget: 9000 });
  assert.ok(small.tokens <= 9000 && small.chapters.length < p.chapters.length + 1);
  const tiny = promptPack("anything", { budget: 1 });
  assert.deepEqual(tiny.chapters.slice(0, 4), ["contents", "start-here", "fields", "limits"], "the always-on chapters are never dropped");
  const had = promptPack("claims with an approval workflow", { have: ["state-machines", "contents"] });
  assert.ok(!had.chapters.includes("state-machines") && !had.chapters.includes("contents"), "a chapter already sent is not sent twice");
  const drafted = promptPack("a simple list", { draft: { resources: [{ name: "A", refs: [], stateMachine: { field: "s", transitions: [] }, permissions: {} }] } });
  assert.ok(drafted.chapters.includes("state-machines") && drafted.chapters.includes("permissions"), "a draft spec's features route chapters");
});

test("promptPack fits every shipped target's request in 15k tokens, with the types it replaces", () => {
  for (const d of readdirSync(join(repo, "targets"), { withFileTypes: true }).filter((x) => x.isDirectory())) {
    const request = readFileSync(join(repo, "targets", d.name, "requests.md"), "utf8");
    const p = promptPack(request);
    assert.ok(p.tokens <= 15_000, `${d.name}: ${p.tokens} tokens`);
  }
});
