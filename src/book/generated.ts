// The parts of the book made from the code, so they cannot drift: the root page's "now" table, the field-type, style,
// backend, error, mistake, recipe and key chapters, and the tables spliced into hand-written chapters through
// `<!-- gen:<name> [arg] -->` markers. Every table reads a constant the generator itself uses.
import { createHash } from "node:crypto";
import { TARGETS } from "../backend/targets";
import { HOUSE_SPEC_JSON_SCHEMA } from "../http/spec";
import { KIT_IDS, MOTION_LEVELS, THEME_IDS } from "../http/ui-options";
import { SPEC_FEATURES } from "../model/features";
import * as messages from "../model/messages";
import { KITS } from "../web/kits";
import { kind as controlKind, LONG_TEXT_NAMES } from "../web/render-pages";
import { THEMES } from "../web/themes";
import { type Chapter, chapterList, chapters, ROOT_ID, type Recipe, recipes } from "./chapters";
import { GATE_STEPS, ISSUES, ISSUE_CODES } from "./issues";
import { KEY_DOCS, schemaKeyRows } from "./keys";
import { activeLints } from "./lint";

export const BOOK_VERSION = 1;

const cell = (s: string): string => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const code = (s: string): string => `\`${s}\``;
const table = (head: string[], rows: string[][]): string => [`| ${head.join(" | ")} |`, `|${head.map(() => " --- ").join("|")}|`, ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`)].join("\n");

/** An 8-character hash of the house schema: it moves when the agent's contract moves. */
export const schemaHash = (): string => createHash("sha256").update(JSON.stringify(HOUSE_SPEC_JSON_SCHEMA)).digest("hex").slice(0, 8);

type Node = Record<string, unknown>;
/** The enum of `ui.layout`, when the schema has it (the layout package adds it). */
function layoutValues(): string[] | undefined {
  const ui = (HOUSE_SPEC_JSON_SCHEMA as unknown as { properties: Record<string, Node> }).properties.ui as Node | undefined;
  const layout = (ui?.properties as Record<string, Node> | undefined)?.layout;
  return Array.isArray(layout?.enum) ? (layout!.enum as string[]) : undefined;
}

// ---------- the root page ----------

/** The "your generator now" table. */
export function genNow(): string {
  const backends = TARGETS.map((t) => {
    const all = SPEC_FEATURES.every((f) => t.supports.has(f));
    return `${t.id}: ${all ? "every feature" : SPEC_FEATURES.filter((f) => t.supports.has(f)).join(", ")}`;
  }).join(" · ");
  const layouts = layoutValues();
  const rows: string[][] = [
    ["Backends", backends],
    ["UI kits", KIT_IDS.map((k, i) => (i === 0 ? `${k} (default)` : k)).join(", ")],
    ["Themes", THEME_IDS.map((t, i) => (i === 0 ? `${t} (the default)` : t)).join(", ")],
    ["Motion", MOTION_LEVELS.map((m) => (m === "subtle" ? "subtle (default)" : m)).join(", ")],
    ...(layouts ? [["Layouts", layouts.join(", ")]] : []),
    ["Field types", "string, text, number, integer, boolean, datetime, money, url, phone, percent, tags (+ format email/date, values)"],
    ["Spec keys", `${schemaKeyRows().length} · lint rules ${activeLints().length} · error codes ${ISSUE_CODES.length} · recipes ${recipes().size}`],
  ];
  return table(["What", "Now"], rows);
}

/** The five rules, from book/chapters/five-rules.md. */
export function fiveRules(): string {
  const ch = chapters().get("five-rules");
  return ch ? ch.body.replace(/^# .*\n+/, "").trim() : "";
}

const keysCell = (ch: Chapter): string => {
  const keys = ch.keys.slice(0, 5).map(code).join(", ");
  return keys + (ch.keys.length > 5 ? ", …" : "");
};

/** The chapter table of the root page: id | Chapter | Read it when | Spec keys. */
export function genChapterTable(): string {
  const rows = chapterList().map((c) => [code(c.id), c.title, c.read_when, keysCell(c) || "none"]);
  return table(["id", "Chapter", "Read it when", "Spec keys"], rows);
}

const FIXED_RECIPES = ["crud-basic", "parent-children", "workflow-resource", "owner-only", "styled-app"];

/** The recipes a request matches best (by trigger phrases), else the fixed five. */
export function topRecipes(request: string | undefined, n = 5): Recipe[] {
  const all = recipes();
  const score = (r: Recipe): number => (request ? r.triggers.filter((t) => request.toLowerCase().includes(t.toLowerCase())).length : 0);
  const ranked = [...all.values()].map((r, i) => ({ r, s: score(r), i })).sort((a, b) => b.s - a.s || a.i - b.i);
  const matched = ranked.filter((x) => x.s > 0).map((x) => x.r);
  const fixed = FIXED_RECIPES.map((id) => all.get(id)).filter((r): r is Recipe => r !== undefined);
  return [...new Set([...matched, ...fixed])].slice(0, n);
}

/** The root page, `contents`. */
export function genContents(request?: string): string {
  const recs = topRecipes(request)
    .map((r) => `- ${code(`recipe/${r.id}`)}: ${r.use_when}`)
    .join("\n");
  return `# codegen: the book of this generator

(version ${BOOK_VERSION}, spec schema ${schemaHash()}.) You write one JSON spec; the generator writes the whole app. Open a chapter with \`book <id>\`; a key, a lint code, an error code or a recipe name works as an id too.

## Your generator now

${genNow()}

## The five rules

${fiveRules()}

## Chapters

${genChapterTable()}

## Most used recipes

${recs}`;
}

// ---------- field types ----------

const CONTROL_WORDS: Record<string, string> = {
  text: "text input",
  textarea: "text area (long text)",
  email: "email input",
  date: "date picker",
  select: "select (a badge in lists, a filter)",
  number: "number input",
  integer: "number input (whole numbers)",
  boolean: "checkbox",
  datetime: "date and time picker (datetime-local, in the person's zone, the zone shown)",
  money: "amount input (the currency's decimals), shown with Intl currency formatting",
  url: "URL input (a link in lists and on the page)",
  tel: "phone input (a tel: link)",
  percent: "number input (shown as 12.5%)",
  tags: "comma-separated input (chips in lists and on the page)",
};

/** The `field-types` chapter. */
export function genFieldTypes(): string {
  const control = (f: Parameters<typeof controlKind>[0]): string => CONTROL_WORDS[controlKind(f)] ?? controlKind(f);
  // The messages name the field by its label; the table shows `<Label>` where the app puts the field's own.
  const L = { name: "<Label>", label: "<Label>" };
  const L_STRING = { ...L, type: "string" as const };
  const L_NUMBER = { ...L, type: "number" as const };
  const L_INTEGER = { ...L, type: "integer" as const };
  const L_BOOLEAN = { ...L, type: "boolean" as const };
  const rows: string[][] = [
    [code(`{ "type": "string" }`), "names, words, codes", `${code(messages.wrongType(L_STRING))}; ${code("Enter a <label>")} when blank; ${code(messages.nul(L))}`, control({ name: "title", type: "string", required: true })],
    [code(`{ "type": "string", "format": "email" }`), "an email address", code(messages.email(L)), control({ name: "email", type: "string", format: "email", required: true })],
    [code(`{ "type": "string", "format": "date" }`), "a calendar day, YYYY-MM-DD", code(messages.date(L)), control({ name: "due", type: "string", format: "date", required: true })],
    [code(`{ "type": "string", "values": ["a", "b"] }`), "one of a fixed list (1 to 50)", code(messages.oneOf(L, ["a", "b"])), control({ name: "kind", type: "string", values: ["a"], required: true })],
    [code(`{ "type": "number" }`), "money, measures, rates", code(messages.wrongType(L_NUMBER)), control({ name: "price", type: "number", required: true })],
    [code(`{ "type": "integer" }`), "counts, seats, whole units (32-bit)", `${code(messages.wrongType(L_INTEGER))}; always inside -2,147,483,648 to 2,147,483,647`, control({ name: "seats", type: "integer", required: true })],
    [code(`{ "type": "boolean" }`), "yes or no", code(messages.wrongType(L_BOOLEAN)), control({ name: "done", type: "boolean", required: true })],
    [code(`{ "type": "datetime" }`), "a moment: always UTC in the API and the database (RFC 3339 with a zone, stored as UTC to the millisecond)", `${code(messages.datetime(L))}; ${code(messages.datetimeZone(L))}`, control({ name: "startsAt", type: "datetime", required: true })],
    [code(`{ "type": "text" }`), "long text: notes, a description (up to 10,000 characters, a 1-line clamp in lists)", `${code(messages.wrongType({ ...L, type: "text" as const }))}; ${code(messages.maxLength(L, 10000))}`, control({ name: "notes", type: "text", required: true })],
    [code(`{ "type": "money", "currency": "EUR" }`), "an exact amount: a decimal text at the currency's decimals (EUR 2, JPY 0, KWD 3), kept as whole minor units; never a float", `${code(messages.wrongType({ ...L, type: "money" as const }))}; ${code(messages.moneyDecimals(L, 2))}`, control({ name: "price", type: "money", required: true })],
    [code(`{ "type": "url" }`), "a web address (http or https)", code(messages.url(L)), control({ name: "website", type: "url", required: true })],
    [code(`{ "type": "phone" }`), "a phone number (7 to 20 characters)", code(messages.phone(L)), control({ name: "phone", type: "phone", required: true })],
    [code(`{ "type": "percent" }`), "a number from 0 to 100 with at most 2 decimals", `${code(messages.wrongType({ ...L, type: "percent" as const }))}; ${code(messages.percentDecimals(L))}`, control({ name: "discount", type: "percent", required: true })],
    [code(`{ "type": "tags" }`), "a list of short words (1 to 40 characters each, at most 20, lower case, once each); with \`values\` a list of choices", `${code(messages.wrongType({ ...L, type: "tags" as const }))}; ${code(messages.maxItems(L, 20))}`, control({ name: "labels", type: "tags", required: true })],
    [code(`{ "type": "file", "accept": ["application/pdf"] }`), "a receipt, a scan, a contract (book attachments)", `${code("Choose a <label>")} when blank; ${code("<Label> must be a file that was uploaded first")}; the type and size checks`, "file input; a download link"],
    [code(`{ "type": "image" }`), "a photo or a picture (book attachments)", `as a file, pictures only`, "file input; a thumbnail"],
  ];
  const long = LONG_TEXT_NAMES.map(code).join(", ");
  return `# Field types

## What it is

A field has one type, and a string may carry a \`format\` or a list of \`values\`. The type decides the API check, the form control and the column. The types are \`string\`, \`number\`, \`integer\`, \`boolean\`, \`datetime\`, \`text\`, \`money\`, \`url\`, \`phone\`, \`percent\`, \`tags\`, and the \`file\` and \`image\` of \`attachments\` (the table below). A time of day without a date is not in the spec; keep it as a \`string\` or a hook (\`book hooks\`).

## When to use

| The request says | Use |
|---|---|
| a name, a title, a code, a short text | \`string\` |
| an email address | \`string\` with \`format: "email"\` |
| a day, a due date, a birthday | \`string\` with \`format: "date"\` |
| "one of", "either", a status, a kind, a category with a fixed set | \`string\` with \`values\` |
| an amount, a weight, a rate | \`number\` (bound it: \`book limits\`) |
| a price, a fee, a balance: money in a currency | \`money\` with a \`currency\` (never \`number\`: a float loses cents) |
| when it starts, a deadline, a time stamp | \`datetime\` (a day alone is \`string\` with \`format: "date"\`) |
| a website, a web link | \`url\` |
| a phone number | \`phone\` |
| a discount, a share, a rate out of 100 | \`percent\` |
| labels, keywords, who it is for | \`tags\` (with \`values\` for a fixed set) |
| how many, seats, units | \`integer\` |
| yes or no, active, done | \`boolean\` |
| a paragraph, notes, a description | \`text\` (or a \`string\` named exactly one of ${long}) |

## The types (generated from the generator)

${table(["Spec", "Use it for", "What the API says", "Form control"], rows)}

Long text is decided by **name**, exactly: a string named one of ${long} gets a text area and no list column. \`details\`, \`comment\` or \`reviewNotes\` are one-line inputs (lint ${code("long_text_by_meaning")}).

## Spec example

\`\`\`spec
{ "resources": [ { "name": "Shipment", "path": "shipments",
  "fields": [
    { "name": "reference", "type": "string", "unique": true },
    { "name": "contactEmail", "type": "string", "format": "email" },
    { "name": "pickupDate", "type": "string", "format": "date" },
    { "name": "kind", "type": "string", "values": ["parcel", "pallet"], "default": "parcel" },
    { "name": "weightKg", "type": "number", "min": 1 },
    { "name": "pieces", "type": "integer", "min": 1 },
    { "name": "fragile", "type": "boolean", "default": false },
    { "name": "pickupAt", "type": "datetime", "optional": true },
    { "name": "declaredValue", "type": "money", "currency": "EUR", "min": 0 },
    { "name": "trackingUrl", "type": "url", "optional": true },
    { "name": "labels", "type": "tags", "optional": true },
    { "name": "notes", "type": "text", "optional": true } ],
  "refs": [], "operations": ["create", "list", "get", "update", "delete"],
  "filters": ["kind"], "counters": [] } ] }
\`\`\`

## Pitfalls

- A date or an email left as plain \`string\` accepts any text. (lint ${code("date_without_format")}, ${code("email_without_format")})
- \`format\` and \`values\` do not go together, and \`values\` is for strings only. (errors ${code("values_with_format")}, ${code("values_not_string_field")})
- A number with no bound accepts negatives. (lint ${code("unbounded_number")})
- Money is sent and answered as **text** (\`"12.50"\`), never a JSON number, and it has the currency's decimals (a third decimal in EUR is refused). Amounts are whole minor units underneath, so sums and the average (half to even) are exact. (errors ${code("money_currency")})
- A \`datetime\` must carry a zone (\`Z\` or \`+02:00\`); the app answers it in UTC, \`2031-04-10T09:30:00.000Z\`, and the form shows it in the person's zone with the zone named.
- Text, datetime, money and tags have no exact-match filter, and tags do not sort. (errors ${code("filter_kind")}, ${code("sort_kind")})
- A prose field named \`comment\` or \`details\` renders as a one-line input. (lint ${code("long_text_by_meaning")})

## Related

\`fields\` · \`limits\` · \`copy\` · \`mistakes\``;
}

// ---------- style ----------

/** Kit, theme and motion tables for the `style` chapter. */
export function genStyleTables(): string {
  const kits = KIT_IDS.map((id) => {
    const kit = KITS[id];
    const libs = Object.entries({ ...kit.dependencies, ...kit.devDependencies }).filter(([n]) => !n.startsWith("@types")).map(([n, v]) => `${n} ${v.replace(/^file:.*/, "(vendored)")}`);
    return [code(id), id === "panel-frame-ui" ? "default; the house component library" : id === "mui" ? "Material UI: say MUI or Material" : "shadcn-style components on Tailwind", libs.join(", ")];
  });
  const themes = THEMES.map((t) => [code(t.id), t.label, t.mode, String(t.density), `${t.radius.sm}/${t.radius.md}/${t.radius.lg}`, t.font.split(",")[0]!.replace(/"/g, ""), t.light.accent]);
  const motion = MOTION_LEVELS.map((m) => [code(m), m === "none" ? "no animation at all; for a calm or reduced-motion look" : m === "subtle" ? "default; short fades and slides" : "springs and list transitions"]);
  return `### Kits

${table(["`ui.kit`", "Pick it when", "Libraries"], kits)}

### Themes

${table(["`ui.theme`", "Name", "Mode", "Density", "Radius sm/md/lg", "Font", "Accent"], themes)}

### Motion

${table(["`ui.motion`", "Means"], motion)}`;
}

// ---------- backends ----------

/** The feature matrix of the `backends` chapter, from each target's `supports`. */
export function genBackends(): string {
  const rows = SPEC_FEATURES.map((f) => [code(f), ...TARGETS.map((t) => (t.supports.has(f) ? "yes" : "no"))]);
  return `# Backends

## What it is

The same spec renders to more than one server: \`typescript\` (Express, zod, drizzle, PGlite; the default) and \`python\` (FastAPI, Pydantic, SQLAlchemy, SQLite). You do not choose in the spec; the build is run with \`--backend <id>\`. A spec that uses a feature the chosen backend lacks is refused before anything is written (exit 2, code ${code("backend_unsupported_feature")}).

## When to use

| The request says | Do |
|---|---|
| nothing about a language | build with the default (\`typescript\`) |
| "Python", "FastAPI", "Django-like" | \`--backend python\`, and read the matrix below first |
| the build says "does not render X yet" | drop X from the spec, or build with the backend the message names |

## What each backend renders (generated)

${table(["Feature", ...TARGETS.map((t) => t.id)], rows)}

\`ui\` means the build can write the React UI with \`--ui\`. A build that needs a feature the chosen backend lacks is a refusal, never a silent drop.

## Pitfalls

- Both backends render every feature in the matrix today. A feature a backend does not render (the matrix says which, if one is added later) cannot be built on it: say so in your answer and build on a backend that has it. (error ${code("backend_unsupported_feature")})
- Custom files are \`*.custom.ts\` on TypeScript and \`*_custom.py\` on Python: the build writes the stub for the backend it was run with. (\`book hooks\`)

## Related

\`errors\` · \`patches\` · \`hooks\``;
}

// ---------- errors and mistakes ----------

const FAMILY: { see: string; title: string }[] = [
  { see: "start-here", title: "Input and shape" },
  { see: "resources", title: "Resources" },
  { see: "fields", title: "Fields" },
  { see: "field-types", title: "Field types and formats" },
  { see: "limits", title: "Limits, defaults and counters" },
  { see: "relations", title: "Relations" },
  { see: "state-machines", title: "State machines and where conditions" },
  { see: "business-rules", title: "Rules between rows" },
  { see: "computed", title: "Computed fields and aggregates" },
  { see: "permissions", title: "Auth and permissions" },
  { see: "login", title: "Real sign-in" },
  { see: "workspaces", title: "Workspaces" },
  { see: "audit", title: "Audit log" },
  { see: "jobs-webhooks", title: "Jobs and webhooks" },
  { see: "attachments", title: "Attachments" },
  { see: "csv", title: "CSV export and import" },
  { see: "hooks", title: "Hooks and actions" },
  { see: "copy", title: "Copy" },
  { see: "checks", title: "Checks" },
  { see: "style", title: "UI options" },
  { see: "layout", title: "Layout and views" },
  { see: "backends", title: "Build" },
  { see: "adopt", title: "Existing databases (table, column, id)" },
  { see: "patches", title: "Regeneration and layout" },
  { see: "errors", title: "Environment" },
];

/** A message pattern read back as text: `…` for what varies. */
export function patternText(re: RegExp): string {
  return re.source
    .replace(/\\\//g, "/")
    .replace(/\(\?[:!=][^)]*\)/g, "")
    .replace(/\.\*\??|\\S\+|\\w\+|\\S\*/g, "…")
    .replace(/\\d\+/g, "N")
    .replace(/\\([.\\^$*+?()[\]{}|])/g, "$1")
    .replace(/^\^/, "")
    .replace(/\$$/, "")
    .replace(/…(\s*…)+/g, "…");
}

/** The `errors` chapter. */
export function genErrors(): string {
  const sections = FAMILY.map((fam) => {
    const rows = ISSUES.filter((i) => i.see === fam.see).map((i) => [code(i.code), code(patternText(i.re)), i.fix, i.exit && i.exit !== 2 ? String(i.exit) : ""]);
    if (!rows.length) return "";
    const withExit = rows.some((r) => r[3] !== "");
    return `### ${fam.title} (book ${code(fam.see)})\n\n${table(withExit ? ["code", "message (… varies)", "fix", "exit"] : ["code", "message (… varies)", "fix"], rows.map((r) => (withExit ? r : r.slice(0, 3))))}`;
  }).filter(Boolean);
  const gate = GATE_STEPS.map((g) => [code(g.code), g.backend, g.cause, g.fix]);
  return `# Errors

## What it is

Every refusal the validators, the build and the gate print has a code. \`check_spec\` returns it with a path, a fix and the chapter to read; the build prints the same line: \`<path> <code>: <message>; fix: <fix>; see book <chapter>\`. The message text is the validator's own and is written for you to read and fix. Exit codes: 2 the spec is refused, 3 the gate failed, 4 regeneration would lose a hand edit, 5 the layout check found a difference.

## When to use

| You see | Do |
|---|---|
| a \`- ...\` line from the build, or an error from \`check_spec\` | find its code below, read the \`fix\`, change the spec, check again |
| \`GATE FAILED (<step>)\` | the code is \`gate_<step>\`; see "Gate" below |
| a code you do not know | \`book <code>\` opens its row |
| a warning, not an error | \`book mistakes\` |

## Spec example

A spec the validator refuses, with the code it gets:

\`\`\`spec-bad expect=transition_to_unknown_state
{ "resources": [ { "name": "Ticket", "path": "tickets",
  "fields": [ { "name": "title", "type": "string" },
              { "name": "status", "type": "string", "values": ["open", "closed"], "default": "open" } ],
  "refs": [], "operations": ["create", "list", "get", "update"], "filters": [], "counters": [],
  "stateMachine": { "field": "status", "transitions": [ { "name": "close", "from": ["open"], "to": "done" } ] } } ] }
\`\`\`

## Codes by family (generated)

${sections.join("\n\n")}

### Gate (exit 3; the code is \`gate_\` plus the step)

${table(["code", "backend", "usual cause", "fix"], gate)}

### Checks from the stepper

After the shape checks, the stepper validates each check's steps and its own codes pass through under the path \`checks[i]\` (\`unknown_action\`, \`unknown_param\`, \`missing_param\`, \`bad_type\`, \`bad_enum\`, \`selector_in_flow\`, and so on), with \`see: stepper:<chapter>\`. Read them with the stepper's own book.

### Build

${table(["code", "exit", "means", "fix"], [[code("model_build_failed"), "2", "the validators passed but the model could not be built (two paths giving one table name)", "rename a resource or a path"]])}

## Things that are not errors

- A \`warning\` or \`info\` line from \`check_spec\`: the build goes on. They are the book's \`mistakes\`.
- \`wrote stub: <path>\`: the build wrote a custom file for you to fill in.
- \`note: <path> is left as it is\`: a custom file no resource asks for any more. It is yours; delete it if you do not want it.

## Pitfalls

- Fix the first error first: later ones often follow from it.
- A gate failure in \`tsc\`, \`mypy\` or \`ruff\` is almost always in your custom file, not the spec.

## Related

\`mistakes\` · \`patches\` · \`backends\``;
}

/** The `mistakes` chapter, from LINTS. */
export function genMistakes(): string {
  const rows = activeLints().map((l) => [code(l.code), l.severity, l.about + (l.request ? " (reads the request)" : ""), l.fixes, code(l.see)]);
  return `# Common mistakes

## What it is

Warnings and notes that \`check_spec\` adds after a spec passes every validator. They never block a build, but each one usually means a wrong screen or a missing rule. Read each, then fix it or decide it is fine. A rule marked "reads the request" stays quiet unless you pass the request text.

## When to use

| You see | Do |
|---|---|
| \`warning <path> <code>: ...\` | find the code below and read its \`see\` chapter |
| nothing at all | the spec has no known mistake; it may still be wrong for the request |

## The rules (generated, ${rows.length})

${table(["code", "severity", "what it catches", "fix", "see"], rows)}

Output line, the same on every surface:

\`\`\`
- warning resources[1].fields[0] display_field_weak: Claim rows will be named by "cause" (it has fixed values); fix: put a short required string first; see book layout
\`\`\`

## Pitfalls

- Do not silence a warning by renaming things until the pattern no longer matches: read what it says about the screen.
- A warning can be right to leave: a free-text filter on a code the user types whole, a cascade you meant.

## Related

\`errors\` · \`start-here\``;
}

// ---------- recipes and keys ----------

/** The `recipes` chapter: an index of recipe/<id>. */
export function genRecipes(): string {
  const rows = [...recipes().values()].map((r) => [code(`recipe/${r.id}`), r.title, r.use_when, r.keys.slice(0, 4).map(code).join(", ")]);
  return `# Recipes

## What it is

A recipe is the numbered sequence for a common app shape: which chapters to read, which keys to write in which order, and the one pitfall that bites. Each ends with the finished spec, which the book's tests validate, lint and render.

## When to use

${table(["id", "Recipe", "Use it when", "Keys"], rows)}

## Pitfalls

- A recipe is a path, not a template: change the names to the request's words, and keep the order of the steps.
- If no recipe fits, start from \`start-here\` and read the chapter for each behaviour the request names.

## Related

\`start-here\` · \`mistakes\``;
}

/** Keys table rows, for the `keys` chapter (every key) or spliced into one chapter's page. */
export function genKeysTable(chapter?: string): string {
  const rows = schemaKeyRows()
    .filter((r) => chapter === undefined || r.chapter === chapter)
    .map((r) => [code(r.path.replace(/^resources\./, "")), r.type + (r.allowed ? ` (${r.allowed})` : ""), r.required ? "required" : "", r.doc, chapter === undefined ? code(r.chapter) : ""]);
  if (!rows.length) return "(no keys of this chapter are in the schema yet)";
  return chapter === undefined ? table(["key", "type", "", "meaning", "chapter"], rows) : table(["key", "type", "", "meaning"], rows.map((r) => r.slice(0, 4)));
}

/** The `keys` chapter. */
export function genKeysChapter(): string {
  return `# Spec keys

## What it is

Every key the house spec has, read from its JSON Schema. A key not in this table does not exist: the build ignores it without an error (lint ${code("unknown_key")}). Paths are written from a resource: \`fields.min\` is \`resources[].fields[].min\`.

## When to use

| You want | Do |
|---|---|
| to know if a key exists | look it up below; if it is missing, say the rule in a hook (\`book hooks\`) |
| the chapter for a key | the last column; \`book <key>\` also works (\`book whileParent\`) |

## Every key (generated)

${genKeysTable()}

## Pitfalls

- \`required\`, \`pattern\`, \`enum\`, \`description\` and \`primaryKey\` are not keys. (lint ${code("unknown_key")})
- A key is documented the day it is in the schema; a chapter never describes a key the schema lacks.

## Related

\`start-here\` · \`mistakes\``;
}

/** The pitfalls of a chapter that its prose does not already cite: the lint rules and error codes that point at it. */
export function genPitfalls(id: string, prose: string): string {
  const cited = (c: string): boolean => prose.includes(`\`${c}\``);
  const lints = activeLints().filter((l) => l.see === id && !cited(l.code)).map((l) => `- ${l.about} (lint ${code(l.code)})`);
  const errs = ISSUES.filter((i) => i.see === id && !cited(i.code)).map((i) => `- ${code(i.code)}: ${i.fix}.`);
  const out = [...lints, ...(errs.length ? [`- Other refusals for this chapter's keys: ${ISSUES.filter((i) => i.see === id && !cited(i.code)).map((i) => code(i.code)).join(", ")}. (\`book errors\`)`] : [])];
  return out.join("\n");
}

/** A recipe as served: its steps, then the finished spec. */
export function recipeText(r: Recipe): string {
  const spec = r.spec === undefined ? "" : `\n\n## The finished spec\n\n\`\`\`spec\n${JSON.stringify(r.spec, null, 2)}\n\`\`\``;
  return `# Recipe: ${r.title}\n\n_Use it when: ${r.use_when}_\n\n${r.body}${spec}`;
}

export { ROOT_ID };
