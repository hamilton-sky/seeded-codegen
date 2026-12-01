// Each wired target's requests.md, held to what its checks use (spec.md § Story 1). A check may only rely on a name
// the request gives: every JSON body field its acceptance file or workflows send or read, every query parameter,
// every literal path segment and every status it asserts. Run 1 lost cells to a request that never said `delta`.
// Everything is read from targets/ at test time; nothing here lists a target, a field or a status.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const repo = join(__dirname, "..");
const read = (...parts: string[]): string => readFileSync(join(repo, ...parts), "utf8");
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Kind = "field" | "query parameter" | "path segment" | "status";
/** A name a check uses, and the file it is used in (repo-relative). */
type Use = { kind: Kind; name: string; file: string };

// ---------- Paths ----------

/**
 * A request path's literal segments and query parameter names. Segments alternate between a resource or action
 * and an id (`/<path>/<id>/<action>`), so a segment in id position is never a name the request must give, and
 * neither is one built from a variable (`${...}` or `{{...}}`).
 */
function pathNames(path: string): { segments: string[]; params: string[] } {
  const [p = "", q = ""] = path.split("?");
  const dynamic = (s: string) => s.includes("${") || s.includes("{{");
  const segments = p.split("/").filter(Boolean).filter((s, i) => i % 2 === 0 && !dynamic(s));
  const params = q.split("&").map((kv) => kv.split("=")[0] ?? "").filter((k) => k !== "" && !dynamic(k));
  return { segments, params };
}

// ---------- The acceptance file ----------

/** Array and string members: `x.length` inside a callback is not a field of the API's JSON. */
const NOT_FIELDS = new Set([
  "length", "some", "every", "map", "filter", "find", "findIndex", "forEach", "flatMap", "includes", "indexOf",
  "at", "slice", "sort", "reduce", "join", "concat", "keys", "values", "entries",
  "toLowerCase", "toUpperCase", "trim", "split", "startsWith", "endsWith",
]);

/** The index just past the bracket that closes the one at `open` (`(` or `{`), skipping strings and templates. */
function closing(src: string, open: number): number {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  const stack: string[] = [];
  for (let i = open; i < src.length; i++) {
    const c = src[i]!;
    if (c === "'" || c === '"' || c === "`") {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      continue;
    }
    if (pairs[c]) stack.push(pairs[c]!);
    else if (c === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return i + 1;
    }
  }
  return src.length;
}

/** Splits an argument list (or an object literal's inside) on its top-level commas. */
function topLevel(src: string): string[] {
  const parts: string[] = [];
  let at = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === "'" || c === '"' || c === "`" || c === "(" || c === "{" || c === "[") {
      i = (c === "(" || c === "{" || c === "[" ? closing(src, i) : closingQuote(src, i)) - 1;
      continue;
    }
    if (c === ",") {
      parts.push(src.slice(at, i));
      at = i + 1;
    }
  }
  parts.push(src.slice(at));
  return parts.map((s) => s.trim()).filter(Boolean);
}

function closingQuote(src: string, open: number): number {
  const q = src[open];
  let i = open + 1;
  while (i < src.length && src[i] !== q) i += src[i] === "\\" ? 2 : 1;
  return i + 1;
}

/** Every key of every object literal in an expression, nested ones included (`{ a }` and `{ a: 1 }` give `a`). */
function objectKeys(expr: string): string[] {
  const keys: string[] = [];
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i]!;
    if (c === "'" || c === '"' || c === "`") {
      i = closingQuote(expr, i) - 1;
      continue;
    }
    if (c !== "{") continue;
    const end = closing(expr, i);
    for (const entry of topLevel(expr.slice(i + 1, end - 1))) {
      const m = /^(?:([A-Za-z_$][\w$]*)|'([^']*)'|"([^"]*)")\s*(?::|$)/.exec(entry);
      if (m && !entry.startsWith("...")) keys.push(m[1] ?? m[2] ?? m[3]!);
      const colon = entry.indexOf(":");
      if (colon >= 0) keys.push(...objectKeys(entry.slice(colon + 1)));
    }
    i = end - 1;
  }
  return keys;
}

/** A string or template literal's text, `${...}` kept as written; undefined for anything else. */
function literalText(expr: string): string | undefined {
  const m = /^(['"`])([\s\S]*)\1$/.exec(expr);
  return m ? m[2] : undefined;
}

/** What an acceptance file's source sends and reads, as `Use`s of `file`. */
function acceptanceUses(src: string, file: string): Use[] {
  const uses: Use[] = [];
  const add = (kind: Kind, name: string) => uses.push({ kind, name, file });

  // app.call(method, path, body): the path's segments and query parameters, the body's keys.
  for (const m of src.matchAll(/\bapp\.call\(/g)) {
    const open = m.index + m[0].length - 1;
    const args = topLevel(src.slice(open + 1, closing(src, open) - 1));
    const path = args[1] === undefined ? undefined : literalText(args[1]);
    if (path !== undefined) {
      const { segments, params } = pathNames(path);
      for (const s of segments) add("path segment", s);
      for (const p of params) add("query parameter", p);
    }
    for (const body of args.slice(2)) for (const k of objectKeys(body)) add("field", k);
  }

  // Fields read: `.body.<name>`, and `x.<name>` inside an array callback `(x) => ...`.
  for (const m of src.matchAll(/\.body\.([A-Za-z_$][\w$]*)/g)) if (!NOT_FIELDS.has(m[1]!)) add("field", m[1]!);
  for (const m of src.matchAll(/\.[A-Za-z]+\(\s*(?:\(\s*([A-Za-z_$][\w$]*)\s*\)|([A-Za-z_$][\w$]*))\s*=>/g)) {
    const param = (m[1] ?? m[2])!;
    const open = m.index + m[0].indexOf("(");
    const callback = src.slice(open, closing(src, open));
    for (const r of callback.matchAll(new RegExp(`(?<![\\w$.])${esc(param)}\\.([A-Za-z_$][\\w$]*)`, "g"))) {
      if (!NOT_FIELDS.has(r[1]!)) add("field", r[1]!);
    }
  }

  // Statuses asserted: `.status, NNN`.
  for (const m of src.matchAll(/\.status\s*,\s*([1-5]\d\d)\b/g)) add("status", m[1]!);
  return uses;
}

// ---------- The workflows ----------

/** Every key of a JSON value's objects, at any depth. */
function jsonKeys(v: unknown, into: string[] = []): string[] {
  if (Array.isArray(v)) for (const x of v) jsonKeys(x, into);
  else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) { into.push(k); jsonKeys(x, into); }
  return into;
}

/** Every step object of a workflow, nested sub-steps included. */
function steps(v: unknown, into: { action: string; extra: Record<string, unknown> }[] = []) {
  if (Array.isArray(v)) for (const x of v) steps(x, into);
  else if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.action === "string") into.push({ action: o.action, extra: (o.extra ?? {}) as Record<string, unknown> });
    for (const x of Object.values(o)) steps(x, into);
  }
  return into;
}

/** What a workflow's http steps send and read, as `Use`s of `file`. */
function workflowUses(workflow: unknown, file: string): Use[] {
  const uses: Use[] = [];
  const add = (kind: Kind, name: string) => uses.push({ kind, name, file });
  for (const { action, extra } of steps(workflow)) {
    if (action === "http_request") {
      if (typeof extra.path === "string") {
        const { segments, params } = pathNames(extra.path);
        for (const s of segments) add("path segment", s);
        for (const p of params) add("query parameter", p);
      }
      for (const k of jsonKeys(extra.json)) add("field", k);
    }
    if ((action === "http_assert_json" || action === "http_store") && typeof extra.path === "string") {
      for (const part of extra.path.split(/[.[\]]/)) if (part !== "" && !/^\d+$/.test(part)) add("field", part);
    }
    if (action === "http_assert_status" && extra.expected !== undefined) {
      for (const s of [extra.expected].flat()) add("status", String(s));
    }
  }
  return uses;
}

// ---------- requests.md ----------

/** The text of every inline code span of a markdown text. */
const codeSpans = (text: string): string[] => [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!);

/** Whether requests.md gives a name the way its kind must be given. */
function named(requests: string, { kind, name }: Use): boolean {
  if (kind === "status") return new RegExp(`(?<![\\w.])${esc(name)}(?!\\w|\\.\\d)`).test(requests);
  const re = kind === "path segment"
    ? new RegExp(`/${esc(name)}(?![A-Za-z0-9_-])`)
    : new RegExp(`(?<![A-Za-z0-9_])${esc(name)}(?![A-Za-z0-9_])`);
  return codeSpans(requests).some((s) => re.test(s));
}

const how: Record<Kind, string> = {
  field: "in backticks",
  "query parameter": "in backticks",
  "path segment": "as `/<segment>` in backticks",
  status: "as a whole number",
};

/** One line per name a target's checks use and its requests.md does not give: the target, the name, the files. */
function missingNames(target: string, requests: string, uses: Use[]): string[] {
  const files = new Map<string, Set<string>>();
  for (const u of uses) {
    if (named(requests, u)) continue;
    const key = `${u.kind} ${u.kind === "status" ? u.name : `\`${u.name}\``}`;
    if (!files.has(key)) files.set(key, new Set());
    files.get(key)!.add(u.file);
  }
  return [...files].map(([key, fs]) => {
    const kind = key.slice(0, key.lastIndexOf(" ")) as Kind;
    return `${target}: requests.md does not name ${key} ${how[kind]} (used in ${[...fs].sort().join(", ")})`;
  });
}

// ---------- The extraction, on a sample ----------

test("the extraction finds what a sample acceptance file and workflow send, read and assert", () => {
  const src = [
    "const thing = (o = {}) => ({ size: 1, ...o });",
    "test('x', async () => {",
    "  const r = await app.call('POST', '/widgets', { label: 'a, b: c', nested: { inner: 1 } });",
    "  assert.equal(r.status, 201); assert.equal(r.body.label, 'a'); assert.ok(r.body.tags.length);",
    "  const w = (await app.call('POST', `/widgets/${r.body.id}/spin`, thing({ turns: 3 }))).body;",
    "  const name = 'n'; await app.call('PUT', '/widgets/nope', { name });",
    "  const l = await app.call('GET', '/widgets?colour=red&page=2');",
    "  assert.ok(l.body.items.every((x) => x.colour === 'red' && x.tags.length > 0));",
    "  assert.ok(l.body.items.some(y => y.id === w.id));",
    "  assert.equal((await app.call('DELETE', `/widgets/${w.id}`)).status, 204);",
    "  assert.equal((await app.call('GET', `/widgets?${q}`)).status, 400, q);",
    "});",
  ].join("\n");
  const sort = (uses: Use[], kind: Kind) => [...new Set(uses.filter((u) => u.kind === kind).map((u) => u.name))].sort();
  const a = acceptanceUses(src, "a.test.mjs");
  assert.deepEqual(sort(a, "field"), ["colour", "id", "inner", "items", "label", "name", "nested", "tags", "turns"]);
  assert.deepEqual(sort(a, "path segment"), ["spin", "widgets"]);
  assert.deepEqual(sort(a, "query parameter"), ["colour", "page"]);
  assert.deepEqual(sort(a, "status"), ["201", "204", "400"]);
  assert.ok(a.every((u) => u.file === "a.test.mjs"));

  const w = workflowUses({
    steps: [
      { action: "http_request", extra: { method: "POST", path: "/widgets/{{wid}}/spin?fast=1", json: { turns: 2, opts: [{ deep: true }] } } },
      { action: "http_assert_status", extra: { expected: 409 } },
      { action: "http_assert_json", extra: { path: "parts.0.weight", equals: 1 } },
      { action: "http_store", extra: { path: "owner", store_as: "o" } },
      { action: "widget_create", extra: { values: { Ignored: 1 } } },
    ],
  }, "w.json");
  assert.deepEqual(sort(w, "field"), ["deep", "opts", "owner", "parts", "turns", "weight"]);
  assert.deepEqual(sort(w, "path segment"), ["spin", "widgets"]);
  assert.deepEqual(sort(w, "query parameter"), ["fast"]);
  assert.deepEqual(sort(w, "status"), ["409"]);
});

test("a sample requests.md is held to each name its checks use, and the failure names the target, file and name", () => {
  const uses: Use[] = [
    { kind: "field", name: "turns", file: "a.test.mjs" },
    { kind: "field", name: "label", file: "w.json" },
    { kind: "query parameter", name: "colour", file: "a.test.mjs" },
    { kind: "path segment", name: "spin", file: "a.test.mjs" },
    { kind: "path segment", name: "widgets", file: "a.test.mjs" },
    { kind: "status", name: "409", file: "w.json" },
    { kind: "status", name: "201", file: "a.test.mjs" },
  ];
  const full = "A widget has a `label`. `POST /widgets/<id>/spin` takes `turns`. Filter with `colour`. 201 or 409.";
  assert.deepEqual(missingNames("widgets", full, uses), []);
  // Named only in prose, not in backticks: not named. A segment needs its slash.
  const prose = "A widget has a label and can `spin`, given turns. Filter with `colour`. 201.";
  assert.deepEqual(missingNames("widgets", prose, uses), [
    "widgets: requests.md does not name field `turns` in backticks (used in a.test.mjs)",
    "widgets: requests.md does not name field `label` in backticks (used in w.json)",
    "widgets: requests.md does not name path segment `spin` as `/<segment>` in backticks (used in a.test.mjs)",
    "widgets: requests.md does not name path segment `widgets` as `/<segment>` in backticks (used in a.test.mjs)",
    "widgets: requests.md does not name status 409 as a whole number (used in w.json)",
  ]);
});

// ---------- Every wired target ----------

/** The wired targets: folders under targets/ holding a target.json and a workflows/ folder. */
function wiredTargets(): string[] {
  const dir = join(repo, "targets");
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "target.json")) && existsSync(join(dir, d.name, "workflows")))
    .map((d) => d.name)
    .sort();
}

/** Everything a target's acceptance file (from target.json) and its workflows/*.json use. */
function targetUses(t: string): Use[] {
  const acceptance = JSON.parse(read("targets", t, "target.json")).acceptance as string;
  assert.ok(typeof acceptance === "string" && existsSync(join(repo, acceptance)), `targets/${t}/target.json should name an acceptance file that exists`);
  const uses = acceptanceUses(read(acceptance), acceptance);
  const dir = join("targets", t, "workflows");
  for (const f of readdirSync(join(repo, dir)).filter((f) => f.endsWith(".json")).sort()) {
    uses.push(...workflowUses(JSON.parse(read(dir, f)), join(dir, f)));
  }
  return uses;
}

test("targets/ holds wired targets", () => {
  assert.ok(wiredTargets().length > 0, "targets/ should hold at least one folder with a target.json and a workflows/ folder");
});

for (const t of wiredTargets()) {
  test(`targets/${t}/requests.md names every field, query parameter, path segment and status its checks use`, () => {
    const uses = targetUses(t);
    // A target whose checks seem to use nothing means the extraction missed its files, not that all is named.
    for (const kind of ["field", "path segment", "status"] as Kind[]) {
      assert.ok(uses.some((u) => u.kind === kind), `${t}: the extraction found no ${kind} in its acceptance file or workflows`);
    }
    const missing = missingNames(t, read("targets", t, "requests.md"), uses);
    assert.deepEqual(missing, [], missing.join("\n"));
  });
}
