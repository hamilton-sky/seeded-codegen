import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateApiSpec, validateHouseSpec, type ApiSpec, type Check } from "../http/spec";
import { buildApiModel, type ApiModel } from "../http/generate";
import { renderWeb } from "./render";

const examples = join(__dirname, "..", "..", "examples", "http");

/** Each example spec and the --ui name it is generated with. */
const EXAMPLES: [string, string][] = [
  ["todos", "todo"],
  ["books", "books"],
  ["contacts", "contacts"],
  ["inventory", "inventory"],
  ["blog", "blog"],
];

const ACTIONS = ["open_list", "create", "edit", "open_detail", "assert_detail", "delete", "counter", "assert_row", "action", "open_home", "open_board", "move_card", "open_tab", "search", "filter_range"];

function load(name: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(examples, `${name}.spec.json`), "utf8")) as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], `${name} spec is valid`);
  return buildApiModel(spec);
}

function file(files: Map<string, string>, path: string): string {
  const text = files.get(path);
  assert.ok(text !== undefined, `${path} is rendered; files: ${[...files.keys()].filter((f) => f.startsWith("stepper-site/")).join(", ")}`);
  return text;
}

/** The rendered stepper site's files, as [path, text], filtered by a path prefix. */
const under = (files: Map<string, string>, prefix: string): [string, string][] => [...files].filter(([p]) => p.startsWith(prefix));

/** Every `Locator(...)` call in a Python text, with its arguments (balanced parentheses). */
function locatorCalls(text: string): string[] {
  const calls: string[] = [];
  for (let i = text.indexOf("Locator("); i !== -1; i = text.indexOf("Locator(", i + 1)) {
    if (/\w/.test(text[i - 1] ?? "")) continue;
    let depth = 0;
    let j = i + "Locator".length;
    for (; j < text.length; j++) {
      if (text[j] === "(") depth++;
      else if (text[j] === ")" && --depth === 0) break;
    }
    calls.push(text.slice(i, j + 1));
  }
  return calls;
}

/** Steps of a workflow, with the sub-steps of any `extra.steps` (an action's own extra keys are not steps). */
function steps(node: unknown): Record<string, unknown>[] {
  if (!Array.isArray(node)) return [];
  return node.flatMap((s: Record<string, unknown>) => [s, ...steps((s.extra as Record<string, unknown> | undefined)?.steps)]);
}

/** Every key used anywhere in a JSON value. */
function keys(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(keys);
  if (node && typeof node === "object") return Object.entries(node).flatMap(([k, v]) => [k, ...keys(v)]);
  return [];
}

for (const [example, name] of EXAMPLES) {
  const model = load(example);
  const files = renderWeb(model, name);
  const poms = `stepper-site/poms/${name}`;
  const site = `stepper-site/stepper/sites/${name}`;
  const pomFiles = under(files, `${poms}/`);
  const glueFiles = under(files, `${site}/pages/`).filter(([p]) => p.endsWith(".py") && !p.endsWith("__init__.py"));

  test(`${example}: the stepper site has the POM and glue layout of the stepper's adding-your-app guide`, () => {
    for (const f of ["__init__.py", "config.py", "pages/__init__.py", "pages/base_page.py"]) file(files, `${poms}/${f}`);
    for (const f of ["__init__.py", "register.py", "pages/__init__.py", `workflows/${name}_smoke.json`]) file(files, `${site}/${f}`);
    assert.ok(glueFiles.length >= 1, "at least one glue module");
    const pomModules = pomFiles.filter(([p]) => /\/pages\/\w+_page\.py$/.test(p) && !p.endsWith("base_page.py"));
    assert.equal(pomModules.length, model.resources.length, `one POM module per resource: ${pomModules.map(([p]) => p).join(", ")}`);
    for (const [path] of under(files, "stepper-site/")) assert.ok(path.startsWith(`${poms}/`) || path.startsWith(`${site}/`), `${path} is under poms/${name} or stepper/sites/${name}`);
  });

  test(`${example}: config.py loads Settings through load_config_data, with ${name.toUpperCase()}_BASE_URL`, () => {
    const text = file(files, `${poms}/config.py`);
    for (const part of ["def load_settings(", "load_config_data(", `"${name.toUpperCase()}_BASE_URL"`, "base_url:", "headless:", "slow_mo_ms:"]) {
      assert.ok(text.includes(part), `config.py has ${part}`);
    }
  });

  test(`${example}: the base page inherits SharedBasePage and no POM imports the stepper or asserts`, () => {
    assert.match(file(files, `${poms}/pages/base_page.py`), /from poms\.shared\.base_page import BasePage as SharedBasePage[\s\S]*class BasePage\(SharedBasePage\)/);
    for (const [path, text] of pomFiles) {
      assert.doesNotMatch(text, /^\s*(from|import) stepper\b/m, `${path} imports from stepper`);
      assert.doesNotMatch(text, /^\s*assert\b/m, `${path} asserts`);
    }
  });

  test(`${example}: every interactive POM element is a Locator, label or role first, with a data-testid css and a description`, () => {
    const all = pomFiles.flatMap(([, text]) => locatorCalls(text)).filter((c) => c !== "Locator()");
    assert.ok(all.length > 0, "the POMs declare Locators");
    for (const call of all) {
      assert.match(call, /\b(label|role)=/, `label or role first: ${call}`);
      assert.match(call, /css=f?"[^"]*\[data-testid='[^']+'\][^"]*"/, `a data-testid css: ${call}`);
      assert.match(call, /description=f?"[^"]{12,}"/, `a specific description: ${call}`);
    }
    const text = pomFiles.map(([, t]) => t).join("\n");
    for (const r of model.resources) {
      for (const f of r.allFields) assert.ok(text.includes(`[data-testid='${r.path}-field-${f.name}']`), `${r.path}.${f.name} has a field Locator`);
      assert.ok(text.includes(`[data-testid='${r.path}-submit']`), `${r.path} has a submit Locator`);
      for (const c of r.counters) {
        assert.ok(text.includes(`[data-testid='${r.path}-counter-${c.action}-input']`), `${r.path} counter ${c.action} input`);
        assert.ok(text.includes(`[data-testid='${r.path}-counter-${c.action}-button']`), `${r.path} counter ${c.action} button`);
      }
    }
  });

  test(`${example}: no POM drops the result of _interact`, () => {
    for (const [path, text] of pomFiles) assert.doesNotMatch(text, /^\s*await self\._interact\(/m, `${path} discards an _interact result`);
  });

  test(`${example}: the glue never queries the page, builds every POM with _build_pom and checks every POM call`, () => {
    for (const [path, text] of glueFiles) {
      assert.doesNotMatch(text, /\.(locator|query_selector|query_selector_all|wait_for_selector|get_by_\w+)\(/, `${path} queries the page`);
      assert.doesNotMatch(text, /\bdef execute\(/, `${path} overrides execute()`);
      assert.doesNotMatch(text, /^\s*await [\w.]+\(/m, `${path} drops the result of an awaited call`);
      assert.doesNotMatch(text, /PlaywrightDriver/, `${path} builds its own driver`);
      const builds = text.match(/self\._build_pom\([^)]*\)/g) ?? [];
      assert.ok(builds.length > 0, `${path} builds POMs with _build_pom`);
      for (const b of builds) assert.match(b, /page=page, resolver=resolver, behaviour=behaviour/, `${path}: ${b}`);
      assert.doesNotMatch(text, /\b\w+Page\(driver/, `${path} constructs a POM directly`);
    }
  });

  test(`${example}: one PageModule (action_prefix "${name}") registers the actions of spec.md § Interfaces as GlueActions`, () => {
    const text = glueFiles.map(([, t]) => t).join("\n");
    assert.equal((text.match(/\(PageModule\):/g) ?? []).length, 1, "one PageModule");
    assert.match(text, new RegExp(`^    action_prefix = "${name}"$`, "m"));
    assert.doesNotMatch(text, /^    site = /m, "site is the stepper's deprecated spelling of action_prefix");
    assert.match(text, /^from stepper\.engine\.glue\.base_page_module import PageModule$/m);
    assert.match(text, /^from stepper\.engine\.glue\.glue_action import GlueAction$/m);
    assert.doesNotMatch(text, /stepper\.engine\.pages\b/, "stepper.engine.pages.* are deprecated aliases of stepper.engine.glue.*");
    assert.match(text, /register_actions\(/);
    const names = [...text.matchAll(/action_name = "([^"]+)"/g)].map((m) => m[1]).sort();
    assert.deepEqual(names, ACTIONS.map((a) => `${name}_${a}`).sort());
    const classes = [...text.matchAll(/class \w+\(GlueAction\):\n\s+"""\n\s+(.+)\n/g)].map((m) => m[1]!);
    assert.equal(classes.length, ACTIONS.length, "every action subclasses GlueAction and has a docstring");
    for (const line of classes) {
      assert.match(line, /[.!?)]$/, `a whole first sentence: ${line}`);
      assert.ok(line.length <= 100, `fits a terminal line: ${line}`);
    }
    assert.match(text, /async def _execute\(self, page, step, resolver, context, behaviour=None\)/);
    const register = file(files, `${site}/register.py`);
    assert.match(register, /def register\(registry, screenshots_dir=None\) -> None:/);
  });

  test(`${example}: the smoke workflow uses only generated actions, no selectors and no when`, () => {
    const workflow = JSON.parse(file(files, `${site}/workflows/${name}_smoke.json`)) as { steps: unknown[] };
    const all = steps(workflow.steps);
    assert.ok(all.length > 0, "the smoke workflow has steps");
    // Custom actions stay out of the smoke workflow: a stub action answers 501 (spec.md § Scope).
    const allowed = new Set(ACTIONS.filter((a) => a !== "action").map((a) => `${name}_${a}`));
    for (const s of all) assert.ok(allowed.has(String(s.action)), `generated action: ${String(s.action)}`);
    for (const k of ["css", "xpath", "selector", "selectors", "element", "when"]) assert.ok(!keys(workflow).includes(k), `no ${k} in the smoke workflow`);
    const resourceOf = (s: Record<string, unknown>): string => String((s.extra as Record<string, unknown>).resource);
    for (const r of model.resources) {
      const mine = all.filter((s) => resourceOf(s) === r.path);
      const actions = mine.map((s) => String(s.action).slice(name.length + 1));
      assert.ok(actions.includes("create"), `${r.path} is created`);
      if (r.operations.includes("list")) assert.ok(actions.includes("open_list") && actions.includes("assert_row"), `${r.path} is listed`);
      if (r.operations.includes("get")) assert.ok(actions.includes("open_detail"), `${r.path} is opened`);
      if (r.operations.includes("get") && (r.operations.includes("update") || r.operations.includes("replace"))) assert.ok(actions.includes("edit"), `${r.path} is edited`);
      else assert.ok(!actions.includes("edit"), `${r.path} has no edit page`);
      assert.equal(actions.filter((a) => a === "counter").length, r.counters.length, `${r.path} uses each counter once`);
    }
    // Parents are created before children and deleted after them.
    const index = (path: string, action: string): number => all.findIndex((s) => resourceOf(s) === path && s.action === `${name}_${action}`);
    for (const r of model.resources) {
      for (const { child } of r.children) {
        const c = model.resources.find((x) => x.name === child)!;
        assert.ok(index(r.path, "create") < index(c.path, "create"), `${r.path} is created before ${c.path}`);
        const del = index(r.path, "delete");
        if (del !== -1 && index(c.path, "delete") !== -1) assert.ok(index(c.path, "delete") < del, `${c.path} is deleted before ${r.path}`);
      }
    }
  });
}

test("blog: the smoke workflow creates a post with its author chosen by display value and deletes it before the author", () => {
  const files = renderWeb(load("blog"), "blog");
  const workflow = JSON.parse(file(files, "stepper-site/stepper/sites/blog/workflows/blog_smoke.json")) as { steps: Record<string, unknown>[] };
  const post = workflow.steps.find((s) => s.action === "blog_create" && (s.extra as Record<string, unknown>).resource === "posts");
  assert.deepEqual((post!.extra as Record<string, unknown>).values, { title: "Title 1", body: "Body 1", published: true, authorId: "Name 1" });
  const deletes = workflow.steps.filter((s) => s.action === "blog_delete").map((s) => (s.extra as Record<string, unknown>).resource);
  assert.deepEqual(deletes, ["posts", "authors"]);
});

test("inventory: the smoke workflow adjusts the counter once and never edits the immutable sku", () => {
  const files = renderWeb(load("inventory"), "inventory");
  const workflow = JSON.parse(file(files, "stepper-site/stepper/sites/inventory/workflows/inventory_smoke.json")) as { steps: Record<string, unknown>[] };
  const counters = workflow.steps.filter((s) => s.action === "inventory_counter");
  assert.equal(counters.length, 1);
  assert.equal((counters[0]!.extra as Record<string, unknown>).action, "adjust");
  for (const s of workflow.steps.filter((x) => x.action === "inventory_edit")) {
    assert.ok(!("sku" in ((s.extra as Record<string, unknown>).values as object)), "sku is immutable");
  }
});

test("a text field with a default: the smoke edit changes it to a value the row does not already have", () => {
  const spec: ApiSpec = {
    resources: [
      {
        name: "Note",
        path: "notes",
        fields: [{ name: "title", type: "string", default: "Untitled" }],
        refs: [],
        operations: ["create", "list", "get", "update", "delete"],
        filters: [],
        counters: [],
      },
    ],
  };
  assert.deepEqual(validateApiSpec(spec), []);
  const files = renderWeb(buildApiModel(spec), "notes");
  const workflow = JSON.parse(file(files, "stepper-site/stepper/sites/notes/workflows/notes_smoke.json")) as { steps: Record<string, unknown>[] };
  const values = (a: string) => workflow.steps.filter((s) => s.action === `notes_${a}`).map((s) => (s.extra as { values: Record<string, unknown> }).values);
  const [created] = values("create");
  const [edited] = values("edit");
  assert.ok(created && edited, `the smoke workflow creates and edits a note: ${JSON.stringify(workflow.steps.map((s) => s.action))}`);
  assert.equal(created.title, "Untitled", "the row is created with the default");
  assert.notEqual(edited.title, created.title, "the edit changes the title, so the check after it can fail");
  const after = workflow.steps.slice(workflow.steps.findIndex((s) => s.action === "notes_edit") + 1).find((s) => s.action === "notes_assert_detail");
  assert.deepEqual((after!.extra as { values: unknown }).values, edited, "the page is checked for the new title");
});

/** The escape-hatches desk spec: Task with three custom actions (one labelled), Memo with none. */
function deskModel(): ApiModel {
  const spec: ApiSpec = {
    resources: [
      {
        name: "Task",
        path: "tasks",
        fields: [{ name: "title", type: "string" }, { name: "done", type: "boolean", default: false }],
        refs: [],
        operations: ["create", "list", "get", "update", "delete"],
        filters: [],
        counters: [],
        actions: [{ name: "mark-done" }, { name: "reopen", label: "Open again" }, { name: "slow-touch" }],
      },
      { name: "Memo", path: "memos", fields: [{ name: "body", type: "string" }], refs: [], operations: ["create", "list", "get", "delete"], filters: [], counters: [] },
    ],
  };
  assert.deepEqual(validateApiSpec(spec), []);
  return buildApiModel(spec);
}

test("custom actions: the detail page POM has one button Locator per action and an ACTIONS tuple, the RESOURCE its actions", () => {
  const files = renderWeb(deskModel(), "desk");
  const task = file(files, "stepper-site/poms/desk/pages/task_page.py");
  assert.match(task, /^from poms\.desk\.pages\.base_page import Action, DetailPage, /m);
  const calls = locatorCalls(task);
  for (const [n, labelText] of [["mark-done", "Mark done"], ["reopen", "Open again"], ["slow-touch", "Slow touch"]] as const) {
    const call = calls.find((c) => c.includes(`[data-testid='tasks-action-${n}']`));
    assert.ok(call, `a Locator for the ${n} button: ${task}`);
    assert.match(call, new RegExp(`role="button",\\s+name="${labelText}",\\s+css="\\[data-testid='tasks-action-${n}'\\]",\\s+description="the ${labelText} button on a task's page"`));
  }
  assert.ok(task.includes(`        ACTION_MARK_DONE = Locator(`), task);
  assert.ok(
    task.includes(
      [
        `    ACTIONS = (`,
        `        Action("mark-done", "Mark done", Locators.ACTION_MARK_DONE),`,
        `        Action("reopen", "Open again", Locators.ACTION_REOPEN),`,
        `        Action("slow-touch", "Slow touch", Locators.ACTION_SLOW_TOUCH),`,
        `    )`,
      ].join("\n"),
    ),
    task,
  );
  assert.ok(task.includes(`    actions=TaskDetailPage.ACTIONS,\n)`), task);
  const memo = file(files, "stepper-site/poms/desk/pages/memo_page.py");
  for (const part of ["Action", "ACTIONS", "actions=", "-action-"]) assert.ok(!memo.includes(part), `memo_page.py has no ${part}`);
});

test("custom actions: base_page.py has an Action descriptor, Resource.actions and DetailPage.click_action returning _interact", () => {
  const base = file(renderWeb(deskModel(), "desk"), "stepper-site/poms/desk/pages/base_page.py");
  assert.match(base, /@dataclass\(frozen=True\)\nclass Action:\n(?:.*\n)*?    name: str\n(?:.*\n)*?    label: str\n(?:.*\n)*?    button: Locator\n/);
  assert.match(base, /class Resource:\n(?:.*\n)*?    actions: tuple = \(\)\n/);
  assert.match(base, /class DetailPage\(BasePage\):[\s\S]*    ACTIONS: tuple = \(\)/);
  const method = /    async def click_action\(self, action: Action\) -> bool:\n([\s\S]*?)\n\n/.exec(base);
  assert.ok(method, "DetailPage.click_action(self, action: Action) -> bool");
  assert.equal((method[1]!.match(/self\._interact\(/g) ?? []).length, 1, "one _interact");
  assert.match(method[1]!, /return await self\._interact\(action\.button, "click"\)/);
});

test("custom actions: <app>_action validates its input, uses click_action and names the action and the POM method", () => {
  const files = renderWeb(deskModel(), "desk");
  const glue = file(files, "stepper-site/stepper/sites/desk/pages/resource_actions.py");
  const start = glue.indexOf("class CustomAction(GlueAction):");
  assert.ok(start !== -1, "a CustomAction glue class");
  const next = glue.indexOf("\n    class ", start + 1);
  const body = glue.slice(start, next === -1 ? glue.indexOf("@classmethod", start) : next);
  for (const part of [
    `action_name = "desk_action"`,
    "known actions",
    "exactly one of extra.values or extra.expect_error",
    "await pom.open_row(row_id)",
    "await pom.click_action(",
    "DetailPage.click_action() did not act",
    "await pom.wait_for_values(",
    "await pom.alert_text()",
    "self._build_pom(resource.detail_page, driver, settings.base_url, page=page, resolver=resolver, behaviour=behaviour)",
  ]) {
    assert.ok(body.includes(part), `CustomAction has ${JSON.stringify(part)}:\n${body}`);
  }
  assert.match(glue, /cls\.CustomAction\(\),/, "registered");
});

// ── Declared params ───────────────────────────────────────────────────────────
// The stepper validates a step's `extra` against its action's declared `params` (stepper/engine/params.py), and
// skips an action that declares none, so the template's declarations must be exactly the keys its code reads. This
// reads the template the way the stepper's own test_action_params_declared.py reads a site: `extra.get("k")`,
// `extra["k"]` and `"k" in extra`, in the class body and in the module-level helpers it calls.

const TEMPLATE = join(__dirname, "..", "..", "src", "web", "stepper-site", "resource_actions.py");

/**
 * A copy of the datatype names in the stepper's TYPES, stepper/engine/params.py in the checkout (main 44b0d51),
 * which is the source of truth: update this set when that file adds or renames a type.
 */
const PARAM_TYPES = new Set(["text", "int", "number", "bool", "text_list", "text_or_list", "url", "path", "context_key", "dot_path",
  "selector", "selector_list", "sql", "sql_params", "object", "text_or_object", "list", "json", "steps"]);

/** The lines after lines[start] that are blank or indented deeper than `indent` spaces: the body of a def or class. */
function body(lines: string[], start: number, indent: number): string {
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() !== "" && line.length - line.trimStart().length <= indent) break;
    out.push(line);
  }
  return out.join("\n");
}

const extraReads = (text: string): string[] => [
  ...[...text.matchAll(/extra\.get\(\s*"([^"]+)"/g)].map((m) => m[1]!),
  ...[...text.matchAll(/extra\[\s*"([^"]+)"\s*\]/g)].map((m) => m[1]!),
  ...[...text.matchAll(/"([^"]+)"\s+(?:not\s+)?in\s+[\w.]*\bextra\b/g)].map((m) => m[1]!),
];
const calls = (text: string): string[] => [...text.matchAll(/(?<![\w.])(_\w+)\(/g)].map((m) => m[1]!);

/** Each GlueAction class: the extra keys its code reads, and the `Param(...)` declarations of its `params`, or null. */
function actionParams(text: string): { name: string; reads: Set<string>; params: { name: string; type: string }[] | null }[] {
  const lines = text.split("\n");
  const helpers = new Map<string, string>();
  lines.forEach((line, i) => {
    const m = /^(?:async )?def (\w+)\(/.exec(line);
    if (m) helpers.set(m[1]!, line + "\n" + body(lines, i, 0));
  });
  const out: { name: string; reads: Set<string>; params: { name: string; type: string }[] | null }[] = [];
  lines.forEach((line, i) => {
    const m = /^    class (\w+)\(GlueAction\):/.exec(line);
    if (!m) return;
    const cls = body(lines, i, 4);
    const reads = new Set(extraReads(cls));
    const seen = new Set<string>();
    const todo = calls(cls);
    while (todo.length) {
      const fn = todo.pop()!;
      if (seen.has(fn) || !helpers.has(fn)) continue;
      seen.add(fn);
      for (const k of extraReads(helpers.get(fn)!)) reads.add(k);
      todo.push(...calls(helpers.get(fn)!));
    }
    const at = cls.search(/^        params = \(/m);
    let params: { name: string; type: string }[] | null = null;
    if (at !== -1) {
      let depth = 0;
      let j = cls.indexOf("(", at);
      for (; j < cls.length; j++) {
        if (cls[j] === "(") depth++;
        else if (cls[j] === ")" && --depth === 0) break;
      }
      params = [...cls.slice(at, j + 1).matchAll(/\bParam\(\s*"([^"]+)",\s*"([^"]+)"/g)].map((p) => ({ name: p[1]!, type: p[2]! }));
    }
    out.push({ name: m[1]!, reads, params });
  });
  return out;
}

/** Every way the template's declared params and the keys its actions read disagree, one line each. */
function paramProblems(text: string): string[] {
  const problems: string[] = [];
  for (const a of actionParams(text)) {
    if (a.params === null) { problems.push(`${a.name} declares no params`); continue; }
    const declared = new Set(a.params.map((p) => p.name));
    for (const k of [...a.reads].sort()) if (!declared.has(k)) problems.push(`${a.name} reads extra.${k} but does not declare it`);
    for (const k of [...declared].sort()) if (!a.reads.has(k)) problems.push(`${a.name} declares ${k} but never reads it`);
    for (const p of a.params) if (!PARAM_TYPES.has(p.type)) problems.push(`${a.name}: ${p.name} has type ${p.type}, not one of the stepper's`);
    if (a.params.length !== declared.size) problems.push(`${a.name} declares a param twice`);
  }
  return problems;
}

test("resource_actions.py: every action declares params, exactly the extra keys it reads, with the stepper's types", () => {
  const text = readFileSync(TEMPLATE, "utf8");
  assert.match(text, /^from stepper\.engine\.params import Param$/m);
  const actions = actionParams(text);
  assert.equal(actions.length, ACTIONS.length, `one GlueAction per action: ${actions.map((a) => a.name).join(", ")}`);
  assert.deepEqual(paramProblems(text), []);
  // The reads are found through the helpers too: _resource, _values, _row_id and _expect_error read extra.
  const create = actions.find((a) => a.name === "CreateAction")!;
  assert.deepEqual([...create.reads].sort(), ["expect_error", "resource", "store_id_as", "values"]);
  // The dashboard belongs to the app, not to one resource: its extra maps resource paths to numbers.
  for (const a of actions.filter((x) => x.name !== "OpenHomeAction")) {
    const resource = a.params!.find((p) => p.name === "resource");
    assert.equal(resource?.type, "text", `${a.name} declares resource as text`);
  }
  assert.match(text, /Param\("resource", "text", required=True/, "resource is required");
});

test("resource_actions.py params check: fails on a key read but not declared, and on one declared but never read", () => {
  const text = readFileSync(TEMPLATE, "utf8");
  const undeclared = text.replace(/^ *Param\("store_id_as".*\n/m, "");
  assert.notEqual(undeclared, text, "the template declares store_id_as on its own line");
  assert.deepEqual(paramProblems(undeclared), ["CreateAction reads extra.store_id_as but does not declare it"]);
  const at = text.indexOf("params = (", text.indexOf("class OpenDetailAction(GlueAction):")) + "params = (".length;
  const unread = text.slice(0, at) + '\n            Param("colour", "text"),' + text.slice(at);
  assert.deepEqual(paramProblems(unread), ["OpenDetailAction declares colour but never reads it"]);
  const undeclaredAll = text.replace(/^        params = \(/m, "        not_params = (");
  assert.ok(paramProblems(undeclaredAll).some((p) => / declares no params$/.test(p)), "an action without params is a problem");
});

// ---------- Spec checks (spec.md § Interfaces, "The spec's checks") ----------

const SMOKE_CHECK: Check = {
  name: "smoke",
  description: "A todo added in the UI can be looked up over HTTP.",
  steps: [
    { action: "todo_create", description: "UI: add a todo", extra: { resource: "todos", values: { Title: "Buy milk" }, store_id_as: "milk_id" } },
    { action: "http_request", description: "API: look it up", extra: { method: "GET", path: "/todos/{{milk_id}}" } },
    { action: "http_assert_status", description: "API: it is there" },
  ],
};

test("renderWeb writes each check as stepper-site/stepper/sites/<ui>/workflows/<ui>_check_<name>.json", () => {
  const other: Check = { name: "list_2", description: "The list answers.", steps: [{ action: "http_request", description: "list", extra: { method: "GET", path: "/todos" } }] };
  const spec = { ...(JSON.parse(readFileSync(join(examples, "todos.spec.json"), "utf8")) as ApiSpec), checks: [SMOKE_CHECK, other] };
  assert.deepEqual(validateHouseSpec(spec), [], "the spec with checks is valid");
  const files = renderWeb(load("todos"), "todo", spec.checks);
  const dir = "stepper-site/stepper/sites/todo/workflows";
  const text = file(files, `${dir}/todo_check_smoke.json`);
  assert.ok(text.endsWith("}\n"), "one trailing newline");
  assert.deepEqual(JSON.parse(text), { name: "todo — check: smoke", description: SMOKE_CHECK.description, steps: SMOKE_CHECK.steps });
  assert.ok(!("extra" in JSON.parse(text).steps[2]), "a step without extra is written without one");
  assert.deepEqual(JSON.parse(file(files, `${dir}/todo_check_list_2.json`)), { name: "todo — check: list_2", description: other.description, steps: other.steps });
  assert.deepEqual([...files.keys()].filter((p) => p.includes("_check_")).sort(), [`${dir}/todo_check_list_2.json`, `${dir}/todo_check_smoke.json`]);
});

test("without checks, or with none, renderWeb writes no check and the same files", () => {
  for (const [example, name] of EXAMPLES) {
    const model = load(example);
    const plain = renderWeb(model, name);
    assert.deepEqual([...plain.keys()].filter((p) => p.includes("_check_")), [], `${example}: no check file`);
    assert.deepEqual([...renderWeb(model, name, [])], [...plain], `${example}: an empty checks list changes nothing`);
  }
});

test("the checks are the third argument only: the rest of the site does not change with them", () => {
  const model = load("todos");
  const withChecks = renderWeb(model, "todo", [SMOKE_CHECK]);
  const without = renderWeb(model, "todo");
  assert.deepEqual([...withChecks].filter(([p]) => !p.includes("_check_")), [...without]);
});

// ---------- field options (spec.md § Interfaces, "The spec's field options") ----------

function optionsModel(fields: Record<string, unknown>[]): ApiModel {
  const spec = {
    resources: [{ name: "Event", path: "events", fields, refs: [], operations: ["create", "list", "get", "update", "delete"], filters: [], counters: [] }],
  } as unknown as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), []);
  return buildApiModel(spec);
}

const EVENT_FIELDS = [
  { name: "start", type: "string", format: "date" },
  { name: "kind", type: "string", values: ["talk", "workshop"] },
  { name: "name", type: "string" },
  { name: "end", type: "string", format: "date" },
  { name: "level", type: "string", values: ["easy", "hard"], default: "hard" },
];

test("field options: the form POM declares a date field as kind date and a values field as kind select", () => {
  const pom = file(renderWeb(optionsModel(EVENT_FIELDS), "fieldopts"), "stepper-site/poms/fieldopts/pages/event_page.py");
  for (const line of [
    `        Field("start", "Start", "date", Locators.FIELD_START),`,
    `        Field("kind", "Kind", "select", Locators.FIELD_KIND),`,
    `        Field("name", "Name", "text", Locators.FIELD_NAME),`,
    `        Field("level", "Level", "select", Locators.FIELD_LEVEL),`,
  ]) assert.ok(pom.includes(line), `${line}\n${pom}`);
});

test("field options: set_value chooses a native select's option with _choose (no wait), types into any other control, and fills a date like text", () => {
  const base = file(renderWeb(optionsModel(EVENT_FIELDS), "fieldopts"), "stepper-site/poms/fieldopts/pages/base_page.py");
  const method = /    async def set_value\(self, field: Field, value\) -> bool:\n([\s\S]*?)\n\n/.exec(base);
  assert.ok(method, "FormPage.set_value");
  const select = /        if field\.kind == "select":\n([\s\S]*?)\n            return await self\._choose\(field\.locator, str\(value\)\)\n/.exec(method[1]!);
  assert.ok(select, "a select field ends in _choose with no wait");
  assert.match(select[1]!, /tagName \?\? null"\) != "SELECT":/, "a control that is not a native select is typed into");
  assert.match(select[1]!, /self\._interact\(field\.locator, "fill", value=str\(value\)\)/);
  assert.match(select[1]!, /\?\.value \?\? null"\) == str\(value\)/, "and read back");
  assert.ok(!/kind == "date"/.test(method[1]!), "a date input is filled with YYYY-MM-DD, as text is");
  assert.match(method[1]!, /if not await self\._interact\(field\.locator, "fill", value=str\(value\)\):/);
});

test("field options: the smoke workflow creates the row with ordered dates and the default or first value, and never edits a date or values field", () => {
  const files = renderWeb(optionsModel(EVENT_FIELDS), "fieldopts");
  const workflow = JSON.parse(file(files, "stepper-site/stepper/sites/fieldopts/workflows/fieldopts_smoke.json")) as { steps: Record<string, unknown>[] };
  const create = workflow.steps.find((s) => s.action === "fieldopts_create")!;
  assert.deepEqual((create.extra as Record<string, unknown>).values, { start: "2030-01-03", kind: "talk", name: "Name 1", end: "2030-01-04", level: "hard" });
  const edits = workflow.steps.filter((s) => s.action === "fieldopts_edit");
  assert.deepEqual(edits.map((s) => (s.extra as Record<string, unknown>).values), [{ name: "Name 2" }], "the edit changes the plain text field");

  // With no plain text field, the edit takes a number rather than a date or a values field.
  const counted = renderWeb(optionsModel([...EVENT_FIELDS.filter((f) => f.name !== "name"), { name: "seats", type: "integer" }]), "fieldopts");
  const steps = (JSON.parse(file(counted, "stepper-site/stepper/sites/fieldopts/workflows/fieldopts_smoke.json")) as { steps: Record<string, unknown>[] }).steps;
  assert.deepEqual(steps.filter((s) => s.action === "fieldopts_edit").map((s) => (s.extra as Record<string, unknown>).values), [{ seats: 2 }]);
});

test("whileParent: the smoke workflow moves the parent into an allowed state on its page before it creates the child", () => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "longtext.spec.json"), "utf8")) as ApiSpec;
  const files = renderWeb(buildApiModel(spec), "longtext");
  const workflow = JSON.parse(file(files, "stepper-site/stepper/sites/longtext/workflows/longtext_smoke.json")) as { steps: { action: string; extra: Record<string, unknown> }[] };
  const move = workflow.steps.findIndex((s) => s.action === "longtext_action");
  const child = workflow.steps.findIndex((s) => s.action === "longtext_create" && s.extra.resource === "tasks");
  assert.ok(move >= 0, "a move step exists");
  assert.ok(move < child, "the move comes before the child's create");
  assert.equal(workflow.steps[move]!.extra.resource, "projects");
  assert.deepEqual(Object.values(workflow.steps[move]!.extra.values as object), ["awaiting-external-review-by-underwriting"]);
});

// ---------- The layouts (board, sheet, tabs, overview): what the stepper site gets only where the spec has them ----------

test("a spec with a board, a sheet, tabs and a dashboard gets their POMs and smoke steps; one without gets none", () => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "targets", "board-demo", "spec.json"), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), []);
  const files = renderWeb(buildApiModel(spec), "boarddemo", [], spec.ui);
  const ticket = file(files, "stepper-site/poms/boarddemo/pages/ticket_page.py");
  assert.match(ticket, /class TicketBoardPage\(BoardPage\):/);
  assert.match(ticket, /board_page=TicketBoardPage,/);
  assert.match(ticket, /states=\("new", "triaged", "in-progress", "resolved", \),/);
  assert.match(ticket, /sheet=True,/);
  assert.match(file(files, "stepper-site/poms/boarddemo/pages/team_page.py"), /tabs=\("tickets", \),/);
  const smoke = JSON.parse(file(files, "stepper-site/stepper/sites/boarddemo/workflows/boarddemo_smoke.json")) as { steps: Record<string, unknown>[] };
  const names = smoke.steps.map((s) => String(s.action));
  for (const action of ["boarddemo_open_board", "boarddemo_open_tab", "boarddemo_open_home"]) assert.ok(names.includes(action), `the smoke workflow has ${action}`);
  const board = smoke.steps.find((s) => s.action === "boarddemo_open_board")!;
  assert.equal((board.extra as Record<string, unknown>).resource, "tickets");
  const home = file(files, "stepper-site/stepper/sites/boarddemo/pages/resource_actions.py");
  assert.match(home, /^HOME = "dashboard"$/m);
  // A spec with none of it has the actions registered (one file for every app) but no step that uses them.
  const plain = renderWeb(load("todos"), "todo");
  const plainSmoke = JSON.parse(file(plain, "stepper-site/stepper/sites/todo/workflows/todo_smoke.json")) as { steps: Record<string, unknown>[] };
  for (const s of plainSmoke.steps) assert.ok(!/_(open_board|open_tab|move_card|open_home)$/.test(String(s.action)), String(s.action));
  assert.doesNotMatch(file(plain, "stepper-site/poms/todo/pages/todo_page.py"), /BoardPage/);
});
