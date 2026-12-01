import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";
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

const ACTIONS = ["open_list", "create", "edit", "open_detail", "assert_detail", "delete", "counter", "assert_row", "action"];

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
      assert.match(call, /css="[^"]*\[data-testid='[^']+'\][^"]*"/, `a data-testid css: ${call}`);
      assert.match(call, /description="[^"]{12,}"/, `a specific description: ${call}`);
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

  test(`${example}: one PageModule (site "${name}") registers the actions of spec.md § Interfaces as GlueActions`, () => {
    const text = glueFiles.map(([, t]) => t).join("\n");
    assert.equal((text.match(/\(PageModule\):/g) ?? []).length, 1, "one PageModule");
    assert.match(text, new RegExp(`site = "${name}"`));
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
