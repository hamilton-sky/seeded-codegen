import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";
import { buildApiModel, type ApiModel } from "../http/generate";
import { renderWeb } from "./render";
import { sampleBody } from "./samples";

const examples = join(__dirname, "..", "..", "examples", "http");

function load(name: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(examples, `${name}.spec.json`), "utf8")) as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], `${name} spec is valid`);
  return buildApiModel(spec);
}

function file(files: Map<string, string>, path: string): string {
  const text = files.get(path);
  assert.ok(text !== undefined, `${path} is rendered; files: ${[...files.keys()].join(", ")}`);
  return text;
}

function has(text: string, ...parts: string[]): void {
  for (const part of parts) assert.ok(text.includes(part), `expected ${JSON.stringify(part)} in:\n${text}`);
}

function hasNot(text: string, ...parts: string[]): void {
  for (const part of parts) assert.ok(!text.includes(part), `did not expect ${JSON.stringify(part)} in:\n${text}`);
}

const EXAMPLES = ["todos", "books", "contacts", "inventory", "blog"];

type Page = { resource: string; page: string; url: string };
type Sample = { resource: string; body: Record<string, unknown>; refs: Record<string, string> };
type UiPages = { pages: Page[]; samples: Sample[] };

const uiPages = (files: Map<string, string>): UiPages => JSON.parse(file(files, "ui-pages.json")) as UiPages;

test("blog: the author detail page gets a nested posts table and the post form an Author select", () => {
  const files = renderWeb(load("blog"), "blog");
  const author = file(files, "src/web/author.tsx");
  has(author, `nested: [{ child: "posts", field: "authorId" }],`, `display: ["name"],`, `edit: null,`, `delete: true,`);
  const post = file(files, "src/web/post.tsx");
  has(
    post,
    `{ name: "authorId", label: "Author", kind: "ref", required: true, ref: "authors" },`,
    `{ name: "body", label: "Body", kind: "textarea", required: true },`,
    `{ name: "published", label: "Published", kind: "boolean", required: false, default: false },`,
    `{ name: "title", label: "Title", kind: "text", required: true },`,
    `filters: ["published"],`,
    `edit: "PATCH",`,
    `nested: [],`,
  );
});

test("todos: the edit page sends PUT, checked with the replace schema", () => {
  const todo = file(renderWeb(load("todos"), "todo"), "src/web/todo.tsx");
  has(todo, `edit: "PUT",`, `replaceTodoSchema as editSchema`, `resourceApi<Row, Create, Edit>("todos", { edit: "PUT", paginate: null })`);
  hasNot(todo, "updateTodoSchema");
});

test("contacts: no edit page, a pagination control, an email field and an optional phone", () => {
  const contact = file(renderWeb(load("contacts"), "contacts"), "src/web/contact.tsx");
  has(
    contact,
    `edit: null,`,
    `editSchema: null,`,
    `paginate: { defaultLimit: 20, maxLimit: 100 },`,
    `{ name: "email", label: "Email", kind: "email", required: true },`,
    `{ name: "phone", label: "Phone", kind: "text", required: false },`,
  );
  hasNot(contact, "replaceContactSchema", "updateContactSchema");
});

test("inventory: an adjust counter control and a read-only SKU on edit", () => {
  const item = file(renderWeb(load("inventory"), "inventory"), "src/web/item.tsx");
  has(
    item,
    `counters: [{ action: "adjust", label: "Adjust", input: "delta", inputLabel: "Adjust delta" }],`,
    `{ name: "sku", label: "Sku", kind: "text", required: true, immutable: true },`,
    `{ name: "quantity", label: "Quantity", kind: "integer", required: false, default: 0 },`,
    `edit: "PATCH",`,
  );
});

test("books: an author filter", () => {
  const book = file(renderWeb(load("books"), "books"), "src/web/book.tsx");
  has(book, `filters: ["author"],`, `{ name: "price", label: "Price", kind: "number", required: true },`);
});

for (const name of EXAMPLES) {
  test(`${name}: one page file per resource, typed from the shared schemas and the drizzle row, wired in routes.tsx`, () => {
    const model = load(name);
    const files = renderWeb(model, "app");
    const routes = file(files, "src/web/routes.tsx");
    for (const r of model.resources) {
      const kebab = r.name.replace(/(?!^)([A-Z])/g, "-$1").toLowerCase();
      const camel = `${r.name[0]!.toLowerCase()}${r.name.slice(1)}`;
      const text = file(files, `src/web/${kebab}.tsx`);
      has(
        text,
        `import type { ${r.name} as Row } from "../db/${kebab}-schema.ts";`,
        `create${r.name}Schema as createSchema`,
        `type Create${r.name} as Create`,
        `from "../shared/${kebab}.ts";`,
        `export const ${camel}Resource: ResourceConfig = {`,
        `path: ${JSON.stringify(r.path)},`,
      );
      // drizzle never enters the bundle: the db schema is imported for its type only.
      assert.equal([...text.matchAll(/from "\.\.\/db\//g)].length, 1, text);
      assert.match(text, /import type \{[^}]*\} from "\.\.\/db\//);
      has(routes, `import { ${camel}Resource } from "./${kebab}.tsx";`);
    }
    // RESOURCES in model order: parents first.
    has(routes, `export const RESOURCES: ResourceConfig[] = [${model.resources.map((r) => `${r.name[0]!.toLowerCase()}${r.name.slice(1)}Resource`).join(", ")}];`);
    const main = file(files, "src/web/main.tsx");
    has(main, `import { RESOURCES } from "./routes.tsx";`, "<Pages home={HOME} resources={RESOURCES} />");
    hasNot(main, `<div id="app-content" />`);
  });

  test(`${name}: per-resource page files hold only data and typed calls: no JSX and no repeated blocks`, () => {
    const files = renderWeb(load(name), "app");
    const pages = [...files].filter(([p]) => /^src\/web\/[^/]+\.tsx$/.test(p) && !["src/web/main.tsx", "src/web/routes.tsx"].includes(p));
    assert.ok(pages.length >= 1);
    for (const [path, text] of pages) {
      assert.doesNotMatch(text, /<[A-Z][A-Za-z]*[\s/>]/, `${path} renders no components itself`);
      assert.ok(text.split("\n").length < 60, `${path} is short: everything shared lives in the runtime`);
    }
  });
}

test("a resource without get, replace/update or delete gets no such page or button", () => {
  const spec: ApiSpec = {
    resources: [{ name: "Memo", path: "memos", fields: [{ name: "text", type: "string" }], refs: [], operations: ["create", "list"], filters: [], counters: [] }],
  };
  const files = renderWeb(buildApiModel(spec), "memo");
  has(file(files, "src/web/memo.tsx"), "list: true,", "get: false,", "edit: null,", "delete: false,", `{ name: "text", label: "Text", kind: "textarea", required: true },`);
  assert.deepEqual(
    uiPages(files).pages.map((p) => p.page),
    ["list", "new", "new-invalid"],
  );
});

test("labels: camelCase split and capitalised; a ref takes its parent's name", () => {
  const spec: ApiSpec = {
    resources: [
      { name: "BlogAuthor", path: "blog-authors", fields: [{ name: "fullName", type: "string" }], refs: [], operations: ["create", "list", "get"], filters: [], counters: [] },
      {
        name: "Note",
        path: "notes",
        fields: [{ name: "dueDateText", type: "string", optional: true }],
        refs: [{ resource: "BlogAuthor", field: "writerId", onDelete: "cascade" }],
        operations: ["create", "list", "get", "replace", "update", "delete"],
        filters: [],
        counters: [{ action: "bump-up", field: "count", input: "byAmount" }],
      },
    ],
  };
  spec.resources[1]!.fields.push({ name: "count", type: "integer" });
  assert.deepEqual(validateApiSpec(spec), []);
  const files = renderWeb(buildApiModel(spec), "notes");
  has(file(files, "src/web/blog-author.tsx"), `title: "Blog authors",`, `singular: "Blog author",`, `{ name: "fullName", label: "Full name", kind: "text", required: true },`);
  const note = file(files, "src/web/note.tsx");
  has(
    note,
    `{ name: "dueDateText", label: "Due date text", kind: "text", required: false },`,
    `{ name: "writerId", label: "Blog author", kind: "ref", required: true, ref: "blog-authors" },`,
    `counters: [{ action: "bump-up", label: "Bump up", input: "byAmount", inputLabel: "Bump up by amount" }],`,
    // with both replace and update, the edit page sends PATCH
    `edit: "PATCH",`,
    `display: ["dueDateText"],`, // no required text field called name, title...: the first text field names the record
  );
});

test("ui-pages.json: every page URL pattern per resource, only the pages that exist", () => {
  const blog = uiPages(renderWeb(load("blog"), "blog"));
  assert.deepEqual(blog.pages, [
    { resource: "authors", page: "list", url: "/ui/authors" },
    { resource: "authors", page: "new", url: "/ui/authors/new" },
    { resource: "authors", page: "new-invalid", url: "/ui/authors/new" },
    { resource: "authors", page: "detail", url: "/ui/authors/:id" },
    { resource: "authors", page: "delete", url: "/ui/authors/:id" },
    { resource: "posts", page: "list", url: "/ui/posts" },
    { resource: "posts", page: "new", url: "/ui/posts/new" },
    { resource: "posts", page: "new-invalid", url: "/ui/posts/new" },
    { resource: "posts", page: "detail", url: "/ui/posts/:id" },
    { resource: "posts", page: "edit", url: "/ui/posts/:id/edit" },
    { resource: "posts", page: "delete", url: "/ui/posts/:id" },
  ]);
  assert.deepEqual(blog.samples, [
    { resource: "authors", body: { name: "Name 1" }, refs: {} },
    { resource: "posts", body: { title: "Title 1", body: "Body 1", published: true }, refs: { authorId: "authors" } },
  ]);
  const todos = uiPages(renderWeb(load("todos"), "todo"));
  assert.deepEqual(
    todos.pages.map((p) => p.page),
    ["list", "new", "new-invalid", "detail", "edit", "delete"],
  );
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

for (const name of EXAMPLES) {
  test(`${name}: ui-pages.json has one valid sample body per resource, parents first`, () => {
    const model = load(name);
    const { samples } = uiPages(renderWeb(model, "app"));
    assert.deepEqual(
      samples.map((s) => s.resource),
      model.resources.map((r) => r.path),
    );
    for (const r of model.resources) {
      const s = samples.find((x) => x.resource === r.path)!;
      for (const f of r.allFields) {
        if (f.isRef) {
          const parent = model.resources.find((p) => p.name === f.isRef!.resource)!;
          assert.equal(s.refs[f.name], parent.path, `${r.name}.${f.name} is named in refs`);
          assert.ok(samples.indexOf(samples.find((x) => x.resource === parent.path)!) < samples.indexOf(s), "parents first");
          assert.ok(!(f.name in s.body), `${r.name}.${f.name} is filled from refs, not the body`);
          continue;
        }
        const v = s.body[f.name];
        if (f.required) assert.ok(v !== undefined, `${r.name}.${f.name} is required`);
        if (v === undefined) continue;
        if (f.type === "string") {
          assert.equal(typeof v, "string");
          assert.ok((v as string).trim() !== "");
          if (f.format === "email") assert.match(v as string, EMAIL);
        } else if (f.type === "boolean") {
          assert.equal(typeof v, "boolean");
        } else {
          assert.equal(typeof v, "number");
          if (f.type === "integer") assert.ok(Number.isInteger(v));
          if (f.min !== undefined) assert.ok((v as number) >= f.min, `${r.name}.${f.name} >= min`);
          if (f.max !== undefined) assert.ok((v as number) <= f.max, `${r.name}.${f.name} <= max`);
        }
      }
    }
  });
}

test("a text field that is not unique, a date or an email is sampled at its default, in ui-pages.json and every row; one with no default stays <Label> <n>", () => {
  const spec: ApiSpec = {
    resources: [
      {
        name: "Booking",
        path: "bookings",
        fields: [
          { name: "guest", type: "string" },
          { name: "status", type: "string", default: "active" },
          { name: "code", type: "string", unique: true },
          { name: "mail", type: "string", format: "email", unique: true },
        ],
        refs: [],
        operations: ["create", "list"],
        filters: [],
        counters: [],
      },
    ],
  };
  assert.deepEqual(validateApiSpec(spec), []);
  const model = buildApiModel(spec);
  const { samples } = uiPages(renderWeb(model, "bookings"));
  assert.deepEqual(samples[0]!.body, { guest: "Guest 1", status: "active", code: "Code 1", mail: "user1@example.com" });
  assert.deepEqual(sampleBody(model.resources[0]!, model, 2).body, { guest: "Guest 2", status: "active", code: "Code 2", mail: "user2@example.com" });
});

test("sample numbers stay within min and max, integers are whole, unique strings are distinct per resource", () => {
  const spec: ApiSpec = {
    resources: [
      {
        name: "Thing",
        path: "things",
        fields: [
          { name: "low", type: "integer", min: 5, max: 7 },
          { name: "ratio", type: "number", min: 0.5, max: 0.75 },
          { name: "neg", type: "integer", max: -3 },
          { name: "mail", type: "string", format: "email", unique: true },
          { name: "on", type: "boolean", default: false },
        ],
        refs: [],
        operations: ["create"],
        filters: [],
        counters: [],
      },
    ],
  };
  assert.deepEqual(validateApiSpec(spec), []);
  const { samples, pages } = uiPages(renderWeb(buildApiModel(spec), "things"));
  assert.deepEqual(samples[0]!.body, { low: 5, ratio: 0.5, neg: -3, mail: "user1@example.com", on: true });
  assert.deepEqual(
    pages.map((p) => p.page),
    ["new", "new-invalid"],
  );
});

/** A spec like the escape-hatches desk: Task with three custom actions (one labelled), Memo with none. */
function actionsSpec(): ApiSpec {
  return {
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
}

test("custom actions: the page config lists them with their label (default: the name split and capitalised)", () => {
  const files = renderWeb(buildApiModel(actionsSpec()), "desk");
  has(
    file(files, "src/web/task.tsx"),
    `  actions: [{ name: "mark-done", label: "Mark done" }, { name: "reopen", label: "Open again" }, { name: "slow-touch", label: "Slow touch" }],`,
  );
  hasNot(file(files, "src/web/memo.tsx"), "actions:");
});

test("custom actions: a resource without them has no actions key in its page config", () => {
  for (const name of EXAMPLES) {
    const files = renderWeb(load(name), "app");
    for (const [path, text] of files) if (/^src\/web\/[^/]+\.tsx$/.test(path)) hasNot(text, "actions:");
  }
});

test("custom actions: the runtime detail page has one header button per action, POSTing {} through the row-action mutation", () => {
  const web = join(__dirname, "..", "..", "web-runtime", "web");
  const runtime = readFileSync(join(web, "detail-page.tsx"), "utf8");
  has(runtime, "resource.actions ?? []", "data-testid={`${p}-action-${a.name}`}", "await action.mutateAsync({ action: a.name, body: {} })");
  assert.match(runtime, /data-testid=\{`\$\{p\}-action-\$\{a\.name\}`\}\s+disabled=\{busy \|\| /, "the button is disabled while busy");
  assert.ok(runtime.includes("!a.from.includes(String(row[a.field]))"), "a transition's button is disabled outside its from-states");
  const queries = readFileSync(join(web, "queries.tsx"), "utf8");
  has(queries, "resource.api.counter(id, action, body)", "onSuccess: (row) => settleRow(client, resource.path, row)");
  const config = readFileSync(join(__dirname, "..", "..", "web-runtime", "web", "config.ts"), "utf8");
  has(config, "export type ActionConfig = {\n  name: string;\n  label: string;\n  field?: string;\n  from?: string[];\n  to?: string;", "actions?: ActionConfig[];");
});

// ---------- field options (spec.md § Interfaces, "The spec's field options") ----------

/** One Event with two date fields and two values fields, one of them with a default. */
function eventModel(): ApiModel {
  const spec = {
    resources: [
      {
        name: "Event",
        path: "events",
        fields: [
          { name: "name", type: "string" },
          { name: "start", type: "string", format: "date" },
          { name: "kind", type: "string", values: ["talk", "workshop", "panel"] },
          { name: "end", type: "string", format: "date" },
          { name: "level", type: "string", values: ["easy", "hard"], default: "hard" },
        ],
        refs: [],
        operations: ["create", "list", "get", "update", "delete"],
        filters: [],
        counters: [],
      },
    ],
  } as unknown as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), []);
  return buildApiModel(spec);
}

test("field options: a date field is kind date, a values field kind select with its values as options", () => {
  has(
    file(renderWeb(eventModel(), "events"), "src/web/event.tsx"),
    `    { name: "name", label: "Name", kind: "text", required: true },`,
    `    { name: "start", label: "Start", kind: "date", required: true },`,
    `    { name: "kind", label: "Kind", kind: "select", required: true, options: ["talk", "workshop", "panel"], tones: { "talk": "neutral", "workshop": "neutral", "panel": "neutral" } },`,
    `    { name: "end", label: "End", kind: "date", required: true },`,
    `    { name: "level", label: "Level", kind: "select", required: false, default: "hard", options: ["easy", "hard"], tones: { "easy": "neutral", "hard": "neutral" } },`,
  );
  for (const name of EXAMPLES) {
    for (const [path, text] of renderWeb(load(name), "app")) if (/^src\/web\/[^/]+\.tsx$/.test(path)) hasNot(text, "options:", `kind: "date"`, `kind: "select"`);
  }
});

test("field options: ui-pages.json samples a row's dates in order (2030-01-01 + n x K + i days) and a values field at its default, else its first value", () => {
  const model = eventModel();
  const { samples } = uiPages(renderWeb(model, "events"));
  assert.deepEqual(samples[0]!.body, { name: "Name 1", start: "2030-01-03", kind: "talk", end: "2030-01-04", level: "hard" });
  assert.deepEqual(sampleBody(model.resources[0]!, model, 2).body, { name: "Name 2", start: "2030-01-05", kind: "talk", end: "2030-01-06", level: "hard" });
});

test("field options: the runtime's FieldKind has date and select, FieldConfig its options", () => {
  const config = readFileSync(join(__dirname, "..", "..", "web-runtime", "web", "config.ts"), "utf8");
  assert.match(config, /export type FieldKind = [^;]*"date"[^;]*;/, "FieldKind has date");
  assert.match(config, /export type FieldKind = [^;]*"select"[^;]*;/, "FieldKind has select");
  assert.match(config, /export type FieldConfig = \{[^}]*\n  options\?: string\[\];\n[^}]*\};/, "FieldConfig has options?: string[]");
});

test("field options: the form renders a date as a TextField of type date, a select as a native SelectField of its options after Choose…", () => {
  const form = readFileSync(join(__dirname, "..", "..", "web-runtime", "web", "form-page.tsx"), "utf8");
  assert.match(form, /type = field\.kind === "email" \? "email" : field\.kind === "date" \? "date" : field\.kind === "datetime" \? "datetime-local"/, "a date input");
  const at = form.indexOf(`if (field.kind === "select")`);
  assert.ok(at >= 0, "a select branch");
  const branch = form.slice(at, form.indexOf("</SelectField>", at));
  has(branch, "<SelectField {...common} aria-label={field.label}", `<option value="">Choose…</option>`, "(field.options ?? []).map((o) => (", "<option key={o} value={o}>", "{o}");
});

test("ui-pages.json: a child whose whileParent leaves out the parent's initial state moves the parent sample first", () => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "held-parent.spec.json"), "utf8")) as ApiSpec;
  const claims = uiPages(renderWeb(buildApiModel(spec), "claims"));
  // in-review through submit for an assessment; closed through close (whose guard wants an assessment, made first) for a verdict.
  assert.deepEqual(
    claims.samples.map((s) => [s.resource, (s as { moves?: unknown }).moves]),
    [
      ["claims", undefined],
      ["assessments", [{ resource: "claims", transition: "submit" }]],
      ["verdicts", [{ resource: "claims", transition: "close" }]],
    ],
  );
});

// ---------- record titles, badges and what a delete means (WP1.3) ----------

test("blog: a record is named by its title field, and what refers to it is told to the delete dialog", () => {
  const files = renderWeb(load("blog"), "blog");
  const author = file(files, "src/web/author.tsx");
  has(author, `display: ["name"],`, `consequences: [{ child: "posts", plural: "posts", singular: "post", onDelete: "restrict", count: { nested: true } }],`);
  const post = file(files, "src/web/post.tsx");
  has(post, `display: ["title"],`);
  hasNot(post, "consequences:");
});

function presentation(): ApiModel {
  const spec = {
    resources: [
      {
        name: "Claim", path: "claims",
        title: ["number", "kind"],
        fields: [
          { name: "number", type: "string", label: "Claim number" },
          { name: "kind", type: "string" },
          { name: "status", type: "string", values: ["new", "paid", "stuck", "withdrawn"], default: "new", tones: { stuck: "danger" } },
          { name: "mood", type: "string", values: ["calm", "tense"], default: "calm" },
        ],
        refs: [], operations: ["create", "list", "get", "delete"], filters: [], counters: [],
        aggregates: [{ name: "itemCount", op: "count", children: "Item" }],
      },
      {
        name: "Item", path: "items",
        fields: [{ name: "what", type: "string" }],
        refs: [{ resource: "Claim", field: "claimId", onDelete: "cascade" }],
        operations: ["create", "list", "get"], filters: [], counters: [],
      },
    ],
  } as unknown as ApiSpec;
  return buildApiModel(spec);
}

test("a values field carries each value's tone: the spec's, else by the value's name", () => {
  const claim = file(renderWeb(presentation(), "p"), "src/web/claim.tsx");
  has(
    claim,
    `{ name: "status", label: "Status", kind: "select", required: false, default: "new", options: ["new", "paid", "stuck", "withdrawn"], tones: { "new": "info", "paid": "success", "stuck": "danger", "withdrawn": "danger" }`,
    `options: ["calm", "tense"], tones: { "calm": "neutral", "tense": "neutral" }`,
  );
});

test("a label is the spec's own, in the config and so in every column, field and message", () => {
  const claim = file(renderWeb(presentation(), "p"), "src/web/claim.tsx");
  has(claim, `{ name: "number", label: "Claim number", kind: "text", required: true },`);
});

test("a title of two fields is listed in order; a count aggregate answers the dialog's child count", () => {
  const claim = file(renderWeb(presentation(), "p"), "src/web/claim.tsx");
  has(claim, `display: ["number", "kind"],`, `consequences: [{ child: "items", plural: "items", singular: "item", onDelete: "cascade", count: { field: "itemCount" } }],`);
});
