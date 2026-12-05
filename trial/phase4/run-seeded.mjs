#!/usr/bin/env node
// The seeded arm of the phase 4 trial (spec.md Story 3): the model, with no tools and structured output, fills a
// house-stack ApiSpec for targets/<target>/requests.md (with HOUSE-STACK.md (HOUSE-STACK-PYTHON.md for a Python target, see stack.mjs) and UI-CONTRACT.md in the prompt), and
// the generator, `node <PHASE4_BUILD> spec.<n>.json app --ui <target>`, writes the whole app in
// <PHASE4_RUNS>/seeded/<target>/<model>/app/. Validator messages (exit 2) go back to the model in the same session.
// When the spec declares hooks or actions, the model is shown each stub the generator wrote and returns the full
// contents of those files only; the app is generated again, and a gate failure (exit 3) after that goes back to the
// model too, unless it is `GATE FAILED (stepper validate)`: that ends the run as gate_failed. A `GATE FAILED (custom
// exports)` (a custom file exports a function the spec never calls) asks for the spec first, once, since the spec may be
// what forgot the rule; the files come after. One budget of 3 retries covers all of it, and the same gate failure twice in a row
// (the same step and the same failed tests or errors, whatever their numbers) ends the run at once as custom_failed with the
// failed items in `reason` (gate-signature.mjs): a failure the model's files do not own would only spend the cost cap. targets/<t>/custom/ is never copied in: the model writes its own.
// The custom-file prompts also show, read from the app each time, its hooks.ts, HttpError's export line of http.ts,
// every module the stubs import and every src/db/<x>-schema.ts. Before the first call, the runner reads the stepper
// book's chapters for spec `checks` (BOOK_CHAPTERS, a site rendered from src/fixtures/hooks.spec.json under the
// target's name); a book it cannot read is a usage refusal. The checks are the app's own and never judge it.
//
// SEEDED_PROMPT=book (default: unchanged) swaps HOUSE-STACK.md and UI-CONTRACT.md in the first prompt for the codegen
// book's prompt pack (src/book/index.ts promptPack: the root page, start-here, fields, limits, up to four chapters the
// request routes to and one recipe, 15k tokens at most). The stepper chapters for `checks` are shown only when the
// pack routed the `checks` chapter. After the first spec the generator accepts, the spec checker's warnings (never
// more than 8) go back once as an optional review turn; a revised spec the generator refuses or fails is dropped and
// the spec before the review is generated again, so the review can only help.
//
// FINISH_GATE=1 (default: off, so old trials stay comparable) runs the finish gate (src/finish: the built app's stepper
// workflows, and screenshots in its own kit and theme, light and dark, desktop and phone, ordinary and long sample data)
// after a build that succeeded. The spec-owned failures go back to the model in the same session as one message, grouped by
// page, each with its hint and the book chapter's text, and the app is generated again from the revised spec; at most
// FINISH_ROUNDS (default 2) times, then the gate looks once more. FINISH_IMAGES=1 attaches the two worst screenshots
// (stream-json input; text only otherwise). The generator's own bugs and a person's custom code are recorded in run.json's
// `finish`, never sent back. The run ledger (RUN_CAP_USD, default 3 x the call cap, on with FINISH_GATE=1 or when set) stops
// a run with status cost_capped before a call that could pass it. PHASE4_FINISH names another finish module (tests).
//
// usage: node trial/phase4/run-seeded.mjs <target> <model>   (model: haiku | opus)
// env:   PHASE4_BUILD_MINUTES (default 20): the generator, gate included, is killed with its process group after this.
//        STEPPER_DIR, STEPPER_PYTHON: the stepper the book is read from (and the generator validates checks with).
// exit:  0 when run.json was written (whatever its status), 2 usage or a refused PHASE4_RUNS, 1 otherwise.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, normalize, posix, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync as readBytes } from "node:fs";
import { CALL_CAP, MODELS, lastLines, runCapUsd, runClaude, spawnGroup, streamUserMessage } from "./claude.mjs";
import { targetStack } from "./stack.mjs";
import { failureSummary, gateSignature } from "./gate-signature.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const DEFAULT_RUNS = "/home/claude/trial-phase4";
const DEFAULT_BUILD = join(REPO, "dist", "backend", "build.js");
/** One budget for validator messages and gate failures after custom files (spec.md § Decisions, Retry budget). */
const MAX_RETRIES = 3;
/** spec.md § Decisions, Limits: 10 minutes per seeded call. */
const CALL_MINUTES = 10;
/** The generator's limit by default: a real todo generation, npm install and gate included, took about 80 s. */
const BUILD_MINUTES = 20;
/** Node's longest timer. */
const MAX_TIMER_MS = 2 ** 31 - 1;
/** The most of the generator's gate output sent back to the model: its head and its tail. */
const GATE_KEEP = 16_000;
/**
 * spec.md § Interfaces, "Child environment": the only variables of ours the generator gets, each when it is set here.
 * Its gate (npm install, tsc, the generated tests) runs the model's *.custom.ts, so the host's tokens must not reach it.
 * The claude CLI calls are not limited by this: they sign in through the environment they have.
 */
const GENERATOR_ENV = [
  "PATH", "HOME", "USER", "LANG", "LC_ALL", "TZ", "TERM", "TMPDIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy",
  "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE", "REQUESTS_CA_BUNDLE", "npm_config_cache",
  "npm_config_https_proxy", "npm_config_noproxy", "NODE_OPTIONS", "STEPPER_DIR", "STEPPER_PYTHON",
  // A Python target's gate: the interpreter its venv is made with, and pip's certificate and settings.
  "CODEGEN_PYTHON", "PIP_CERT", "PIP_CONFIG_FILE", "PIP_INDEX_URL",
];
const generatorEnv = () => Object.fromEntries(GENERATOR_ENV.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));

class Usage extends Error {}

const usage = (msg) => { throw new Usage(`${msg}\nusage: node trial/phase4/run-seeded.mjs <target> <model>`); };
const inside = (p, root) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);
const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d;
/** Text on the terminal: every control character but newline shown as \xNN. */
const printable = (t) => String(t).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);

/** The real path of p, or of its nearest existing ancestor with the rest appended (p need not exist). */
function realPathOf(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const up = dirname(cur);
    if (up === cur) break;
    rest.unshift(basename(cur));
    cur = up;
  }
  return join(realpathSync(cur), ...rest);
}

/** Folders under targets/ holding a target.json and a workflows/ folder (spec.md § Interfaces). */
function wiredTargets() {
  const dir = join(REPO, "targets");
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "target.json")) && existsSync(join(dir, d.name, "workflows")))
    .map((d) => d.name).sort();
}

// ---------- The schemas ----------

/**
 * The house stack's ApiSpec schema, HOUSE_SPEC_JSON_SCHEMA (src/http/house-schema.ts): API_SPEC_JSON_SCHEMA plus
 * hooks, actions, the field options, the business rules, `checks` and `ui`; validateHouseSpec checks the rest. It is
 * the generator's own, so the model can ask for everything the generator takes (a hand-built copy here once left out
 * `ui`, and no seeded app could ask for the kit its request named).
 */
function specSchema() {
  return createRequire(import.meta.url)(join(REPO, "dist", "http", "spec.js")).HOUSE_SPEC_JSON_SCHEMA;
}

const FILES_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["files"],
  properties: {
    files: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["path", "content"],
        properties: { path: { type: "string" }, content: { type: "string" } },
      },
    },
  },
};

// ---------- The prompts ----------

/** The type section of src/http/spec.ts, read at run time: from `export type FieldType` up to `const fieldSchema`. */
function specTypes() {
  const file = join(REPO, "src", "http", "spec.ts");
  const src = readFileSync(file, "utf8");
  const start = src.indexOf("export type FieldType");
  const end = src.indexOf("const fieldSchema");
  if (start < 0 || end <= start) throw new Error(`${file} no longer has "export type FieldType" before "const fieldSchema"`);
  return src.slice(start, end).trim();
}

/** The stepper book's chapters the spec prompt shows for `checks` (spec.md Story 4), for a target. */
const BOOK_CHAPTERS = (target) => ["rules", `site/${target}`, "block/http_request", "block/http_assert_status", "block/http_assert_json", "block/http_store"];

/**
 * BOOK_CHAPTERS, read with readBook() from a stepper site rendered from src/fixtures/hooks.spec.json under the target's
 * name: the generic blocks' docs, never a reference spec. Any failure is a usage refusal, before any model call.
 */
async function readBookChapters(target) {
  const req = createRequire(import.meta.url);
  const fixture = join(REPO, "src", "fixtures", "hooks.spec.json");
  const root = mkdtempSync(join(tmpdir(), "run-seeded-book-"));
  try {
    const { buildApiModel } = req(join(REPO, "dist", "http", "generate.js"));
    const { renderWeb } = req(join(REPO, "dist", "web", "render.js"));
    const { readBook } = req(join(REPO, "dist", "web", "stepper-tools.js"));
    for (const [p, text] of renderWeb(buildApiModel(JSON.parse(readFileSync(fixture, "utf8"))), target)) {
      if (!p.startsWith("stepper-site/")) continue;
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), text);
    }
    return await readBook({ siteDir: join(root, "stepper-site"), chapters: BOOK_CHAPTERS(target) });
  } catch (e) {
    usage(`could not read the stepper book's chapters ${BOOK_CHAPTERS(target).join(", ")} (STEPPER_DIR ${process.env.STEPPER_DIR ?? "unset"}): ${e instanceof Error ? e.message : e}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** What the spec prompt says the generator writes, and where a resource's custom file goes, per backend. */
const BACKEND_TEXT = {
  typescript: { server: "the Express + zod + drizzle server on PGlite with its migrations and tests", custom: "`src/server/<name>.custom.ts`" },
  python: { server: "the FastAPI + Pydantic + SQLAlchemy server on SQLite with its Alembic migrations and pytest tests", custom: "`server/<name>_custom.py` (Python)" },
};

function specPrompt(target, book, stack = targetStack(target), pack = null) {
  const read = (...p) => readFileSync(join(REPO, ...p), "utf8").trim();
  const chapters = (book ?? []).map((c) => `### book ${c.chapter}\n\n${c.text.trim()}`).join("\n\n");
  const b = BACKEND_TEXT[stack.backend];
  return `You configure a code generator. You fill in one house-stack ApiSpec, and the generator writes the whole app from it: ${b.server}, and the React UI with its pages. You never write the app's code. The one exception: a resource that declares \`hooks\` or \`actions\` gets a file ${b.custom}. The generator writes a stub of it, and you are then asked for its full contents. You write nothing else.

A rule the request asks for that the spec cannot express (its fields, refs, operations, filters and counters) belongs in a hook or an action, which you then write in that resource's custom file. Do not leave such a rule out.

The ApiSpec format (TypeScript, from the generator's source):
\`\`\`ts
${specTypes()}
\`\`\`

${pack ? bookIntro(stack, pack) : `The two documents below describe the app the generator writes from your spec and how it is checked. You do not build any of it yourself: the resource paths, field names and actions you choose become the routes, labels and page elements they describe.

${stack.house.trim()}${stack.kitNote ? `\n\n${stack.kitNote.trim()}` : ""}

The request may ask for a look (a UI kit, a theme, an amount of motion): the spec's \`ui\` sets it.

---

${read("trial", "phase4", "UI-CONTRACT.md")}`}

${pack && !chapters ? "" : `---

Self-checks (optional)

The spec may also carry \`checks\` (the \`Check\` type above): self-tests the app ships in its stepper site, each written as a stepper workflow \`${target}_check_<name>.json\`. A check's steps use the app's own UI blocks (\`${target}_create\`, \`${target}_open_list\` and the rest) and the http blocks; \`extra\` holds a block's params. The generator validates every check with the stepper before it writes anything, and a block or param the stepper does not know comes back to you with the generator's other messages. The checks are the app's own: they are never used to judge or score it, and leaving them out costs nothing. The book chapters below document those blocks. The site chapter was rendered from an example spec with one resource, \`items\`; your app's blocks have the same names and params, with your resources' paths.

${chapters}

`}---

Fill in the ApiSpec for this request:

${read("targets", target, "requests.md")}

Answer with the ApiSpec as your structured output.`;
}

// ---------- The codegen book (SEEDED_PROMPT=book) ----------

/** SEEDED_PROMPT: "book" or, by default, the prompt the runner has always built. Anything else is a usage refusal. */
function promptMode(env = process.env) {
  const v = env.SEEDED_PROMPT ?? "";
  if (v === "" || v === "default") return "default";
  if (v === "book") return "book";
  usage(`SEEDED_PROMPT must be "book" or "default"; got ${JSON.stringify(v)}`);
}

/** The compiled book (dist/book/index.js): book(), checkSpec(), promptPack(), issueLine(). Needs `npm run build`. */
function bookApi() {
  try {
    return createRequire(import.meta.url)(join(REPO, "dist", "book", "index.js"));
  } catch (e) {
    usage(`SEEDED_PROMPT=book needs the compiled book (npm run build): ${e instanceof Error ? e.message : e}`);
  }
}

/** The book's pack for a request: its text, the chapters in it, and the request. A Python target also gets `backends`. */
function bookPack(target, stack) {
  const request = readFileSync(join(REPO, "targets", target, "requests.md"), "utf8");
  const api = bookApi();
  const pack = api.promptPack(request);
  const extra = stack.backend === "python" ? `\n\n---\n\n${api.book("backends")}` : "";
  return { text: pack.text + extra, chapters: stack.backend === "python" ? [...pack.chapters, "backends"] : pack.chapters, request };
}

/** What replaces HOUSE-STACK.md and UI-CONTRACT.md in the first prompt: a line on what follows, the kit note and the pack. */
function bookIntro(stack, pack) {
  return `The book below describes this generator: what each key of the spec says, what the app gets from it and the mistakes to avoid. You do not build any of the app yourself: the resource paths, field names and actions you choose become the routes, labels and page elements it generates. A rule no key says is a hook or an action.${stack.kitNote ? `\n\n${stack.kitNote.trim()}` : ""}

${pack.text}`;
}

/** The spec checker's warnings for a spec, as `- ` lines (at most 8, warnings first) and the chapters they point at. */
async function bookWarnings(spec, request) {
  const api = bookApi();
  const result = await api.checkSpec(spec, { request });
  const found = [...result.warnings, ...result.info.filter((i) => i.severity === "warning")].slice(0, 8);
  const see = [...new Set(found.map((i) => i.see).filter((x) => x && !x.startsWith("stepper:")))].slice(0, 2);
  const chapters = see.map((id) => `### book ${id}\n\n${api.book(id)}`).join("\n\n").slice(0, 12_000);
  return { lines: found.map((i) => api.issueLine(i)), chapters };
}

const reviewPrompt = ({ lines, chapters }) => `The generator accepted that spec. The spec checker has warnings: each one builds, but usually as a wrong screen or a missing rule. Fix the ones that are real for the request and leave the ones that are right.
${lines.join("\n")}

${chapters}

Return the ApiSpec, whole, as your structured output, changed or not.`;

const retryPrompt = (problems) => `The generator rejected that spec:
${problems}

Return the corrected ApiSpec, whole, as your structured output.`;

/**
 * What the stubs build on, read from the generated app now (spec.md § Decisions, "What the custom-file prompt shows"),
 * each under a heading with its path: src/server/hooks.ts, the HttpError export line of src/server/http.ts, every
 * other app module a stub imports, then every src/db/<x>-schema.ts not shown yet. A file that is not there is left out.
 */
function appContext(app, stubs, python = false) {
  if (python) return pythonContext(app, stubs);
  const read = (rel) => {
    const file = resolve(app, rel);
    if (!inside(file, app) || !existsSync(file)) return null;
    try { return readFileSync(file, "utf8"); } catch { return null; }
  };
  const shown = [];
  const seen = new Set(stubs.map((s) => s.path));
  const show = (rel, heading, text) => {
    seen.add(rel);
    if (text !== null) shown.push(`### ${heading}\n\`\`\`ts\n${text.trimEnd()}\n\`\`\``);
  };
  show("src/server/hooks.ts", "src/server/hooks.ts", read("src/server/hooks.ts"));
  const http = read("src/server/http.ts");
  const line = http === null ? null : /^export class HttpError\b.*$/m.exec(http)?.[0] ?? null;
  show("src/server/http.ts", "src/server/http.ts (its HttpError export line)", line);
  for (const s of stubs) {
    for (const m of s.text.matchAll(/^\s*import\b[^;]*?\bfrom\s+"(\.{1,2}\/[^"]+)"/gm)) {
      const rel = posix.normalize(posix.join(posix.dirname(s.path), m[1]));
      if (seen.has(rel) || rel.startsWith("../")) continue;
      show(rel, rel, read(rel));
    }
  }
  const db = join(app, "src", "db");
  const schemas = existsSync(db) ? readdirSync(db).filter((f) => f.endsWith("-schema.ts")).sort() : [];
  for (const f of schemas) if (!seen.has(`src/db/${f}`)) show(`src/db/${f}`, `src/db/${f}`, read(`src/db/${f}`));
  if (!shown.length) return "";
  return `\n\nWhat the stubs build on, as generated in this app:\n\n${shown.join("\n\n")}`;
}

/**
 * appContext for a Python app: server/hooks.py, the HttpError class line of server/http.py, every server module a stub
 * imports (`from server.x import ...`), then every server/tables/<x>.py not shown yet.
 */
function pythonContext(app, stubs) {
  const read = (rel) => {
    const file = resolve(app, rel);
    if (!inside(file, app) || !existsSync(file)) return null;
    try { return readFileSync(file, "utf8"); } catch { return null; }
  };
  const shown = [];
  const seen = new Set(stubs.map((s) => s.path));
  const show = (rel, heading, text) => {
    seen.add(rel);
    if (text !== null) shown.push(`### ${heading}\n\`\`\`python\n${text.trimEnd()}\n\`\`\``);
  };
  show("server/hooks.py", "server/hooks.py", read("server/hooks.py"));
  const http = read("server/http.py");
  const line = http === null ? null : /^class HttpError\b.*$/m.exec(http)?.[0] ?? null;
  show("server/http.py", "server/http.py (its HttpError class line)", line);
  for (const s of stubs) {
    for (const m of s.text.matchAll(/^\s*from\s+(server(?:\.[A-Za-z_]\w*)+)\s+import\b/gm)) {
      const rel = `${m[1].split(".").join("/")}.py`;
      if (seen.has(rel)) continue;
      show(rel, rel, read(rel));
    }
  }
  const tables = join(app, "server", "tables");
  const files = existsSync(tables) ? readdirSync(tables).filter((f) => f.endsWith(".py") && f !== "__init__.py").sort() : [];
  for (const f of files) if (!seen.has(`server/tables/${f}`)) show(`server/tables/${f}`, `server/tables/${f}`, read(`server/tables/${f}`));
  if (!shown.length) return "";
  return `\n\nWhat the stubs build on, as generated in this app:\n\n${shown.join("\n\n")}`;
}

function customPrompt(stubs, context) {
  const fence = (p) => (p.endsWith(".py") ? "python" : "ts");
  const shown = stubs.map((s) => `### ${s.path}\n\`\`\`${fence(s.path)}\n${s.text.trimEnd()}\n\`\`\``).join("\n\n");
  return `The generator accepted the spec and wrote the app. For the hooks and actions the spec declares, it wrote ${stubs.length === 1 ? "this stub" : "these stubs"}:

${shown}${context}

Return the full contents of ${stubs.length === 1 ? "this file" : "each of these files"} as your structured output, \`{files: [{path, content}]}\`, with \`path\` exactly as above (${stubs.map((s) => s.path).join(", ")}). Implement every hook and action the stub declares so the request's rules hold, keeping its exports and signatures; the modules it imports are generated. Only these paths are written; any other is ignored.`;
}

/** A custom file exports a function the spec never calls: the spec may be what is wrong, so the spec comes back first. */
const mismatchPrompt = (output) => `The generator refused your custom files: they export functions the spec never calls, so those rules would never run.
${output}

If the request needs such a rule, return the ApiSpec corrected to declare it (an action, a hook, a transition with "effect": true, or a custom job). If not, return the same ApiSpec unchanged, and you will then be asked for the files. Return the ApiSpec, whole, as your structured output.`;

const gatePrompt = (output, stubs, context) => `The app failed the generator's gate with your custom files:
${output}

Return the corrected full contents of the custom files as your structured output, \`{files: [{path, content}]}\`, with the paths ${stubs.map((s) => s.path).join(", ")}.${context}`;

/** The generator's output for the model: from its GATE FAILED line, at most GATE_KEEP characters (head and tail). */
function gateOutput(text) {
  const at = text.indexOf("GATE FAILED");
  const from = (at >= 0 ? text.slice(at) : text).trim();
  if (from.length <= GATE_KEEP) return from;
  return `${from.slice(0, GATE_KEEP / 2)}\n[... ${from.length - GATE_KEEP} characters cut ...]\n${from.slice(-GATE_KEEP / 2)}`;
}

// ---------- The finish gate (FINISH_GATE=1) ----------

/** FINISH_GATE, FINISH_ROUNDS, FINISH_IMAGES and the run ledger's cap for a model; a bad value is a usage refusal. */
function finishOptions(model, env = process.env) {
  const flag = (name) => {
    const v = env[name] ?? "";
    if (v === "" || v === "0") return false;
    if (v === "1") return true;
    return usage(`${name} must be 1 or 0, got ${JSON.stringify(v)}`);
  };
  const on = flag("FINISH_GATE");
  const images = flag("FINISH_IMAGES");
  let rounds = 2;
  if (env.FINISH_ROUNDS !== undefined && env.FINISH_ROUNDS !== "") {
    rounds = Number(env.FINISH_ROUNDS);
    if (!Number.isInteger(rounds) || rounds < 0 || rounds > 5) usage(`FINISH_ROUNDS must be a whole number from 0 to 5, got ${JSON.stringify(env.FINISH_ROUNDS)}`);
  }
  let runCap = null;
  try {
    // The ledger is part of this feature: without FINISH_GATE and without a RUN_CAP_USD of its own, a run is not capped.
    if (on || (env.RUN_CAP_USD ?? "") !== "") runCap = runCapUsd(model, env);
  } catch (e) {
    usage(e instanceof Error ? e.message : String(e));
  }
  return { on, images, rounds, runCap };
}

/** The finish module: PHASE4_FINISH (tests), else the compiled src/finish (dist/finish/index.js). */
function finishApi() {
  const file = process.env.PHASE4_FINISH ? resolve(process.env.PHASE4_FINISH) : join(REPO, "dist", "finish", "index.js");
  try {
    return createRequire(import.meta.url)(file);
  } catch (e) {
    return usage(`FINISH_GATE=1 needs the compiled finish gate (npm run build) at ${file}: ${e instanceof Error ? e.message : e}`);
  }
}

// ---------- The run ----------

/** A stub path the generator printed: relative, normalised and inside app/; else why not. */
/** PHASE4_BUILD_MINUTES as a positive number of minutes Node can time, else a usage error. */
function buildMinutes(env = process.env) {
  const raw = env.PHASE4_BUILD_MINUTES;
  if (raw === undefined) return BUILD_MINUTES;
  const minutes = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(minutes) || minutes <= 0) usage(`PHASE4_BUILD_MINUTES must be a positive number of minutes, got ${JSON.stringify(raw)}`);
  if (minutes * 60_000 > MAX_TIMER_MS) usage(`PHASE4_BUILD_MINUTES must be at most ${Math.floor(MAX_TIMER_MS / 60_000)} minutes (Node's longest timer), got ${JSON.stringify(raw)}`);
  return minutes;
}

function stubPathProblem(p, app) {
  if (!p || isAbsolute(p) || normalize(p) !== p || p.split("/").includes("..")) return `"${p}" is not a plain relative path`;
  if (!inside(resolve(app, p), app)) return `"${p}" leaves the app folder`;
  return null;
}

async function runCell(target, model) {
  const targets = wiredTargets();
  if (!targets.includes(target)) usage(`unknown target ${JSON.stringify(target)}: expected one of ${targets.join(", ")}`);
  if (!Object.hasOwn(MODELS, model)) usage(`unknown model ${JSON.stringify(model)}: expected one of ${Object.keys(MODELS).join(", ")}`);
  const runs = resolve(process.env.PHASE4_RUNS || DEFAULT_RUNS);
  const runsReal = realPathOf(runs);
  const repoReal = realpathSync(REPO);
  if (inside(runsReal, repoReal)) usage(`refusing PHASE4_RUNS ${runs}: its real path ${runsReal} is inside the repo ${repoReal}`);
  const buildScript = process.env.PHASE4_BUILD ? resolve(process.env.PHASE4_BUILD) : DEFAULT_BUILD;
  const buildLimit = buildMinutes();

  const schema = JSON.stringify(specSchema());
  const files = JSON.stringify(FILES_SCHEMA);
  const stack = targetStack(target);
  const python = stack.backend === "python";
  const book = promptMode() === "book";
  const pack = book ? bookPack(target, stack) : null;
  const firstPrompt = specPrompt(target, pack && !pack.chapters.includes("checks") ? null : await readBookChapters(target), stack, pack);
  const modelId = MODELS[model];
  const cap = CALL_CAP.seeded[model];
  const fin = finishOptions(model);

  mkdirSync(runs, { recursive: true });
  const runsNow = realpathSync(runs);
  const cell = join(runs, "seeded", target, model);
  // A symlinked seeded/ or <target>/ would have the rmSync below delete outside PHASE4_RUNS.
  if (!inside(realPathOf(cell), runsNow)) usage(`refusing the cell ${cell}: its real path ${realPathOf(cell)} does not lie inside PHASE4_RUNS (${runsNow})`);
  rmSync(cell, { recursive: true, force: true });
  mkdirSync(cell, { recursive: true });
  const app = join(cell, "app");

  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const run = {
    arm: "seeded", target, model, modelId, status: "ok", reason: "", seconds: 0, calls: 0, costUsd: 0, costEstimated: false,
    tokens: { input: 0, output: 0, cacheRead: null, cacheCreation: null }, turns: 0, startedAt, subtype: null, isError: null,
    retries: 0, app: null, spec: null, custom: [],
  };
  const notes = [];
  let session = null;
  const end = (status, reason) => ({ status, reason });

  /**
   * One CLI call; null when it answered, else the status and reason that end the run. `images` (PNG paths) go along as
   * image blocks, which needs the CLI's stream-json input: the prompt then travels on stdin instead of in argv.
   */
  async function call(prompt, schemaText, images = []) {
    if (run.calls > 0 && !session) return { done: end("model_error", "the previous call left no session_id to resume") };
    // The run ledger: what is spent plus the most this call may cost must stay within the run's cap.
    if (fin.runCap !== null && run.costUsd + cap > fin.runCap) {
      return { done: end("cost_capped", `the run's cost cap is $${fin.runCap}: $${round(run.costUsd, 4)} is spent and the next call may cost up to $${cap}, so it was not made (RUN_CAP_USD)`) };
    }
    const common = ["--model", modelId, "--max-budget-usd", String(cap), "--tools", "", "--strict-mcp-config", "--json-schema", schemaText];
    const withImages = images.length > 0;
    const args = withImages
      ? ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", ...common]
      : ["-p", prompt, "--output-format", "json", ...common];
    if (session) args.push("--resume", session);
    run.calls++;
    const input = withImages ? streamUserMessage(prompt, images.map((f) => readBytes(f).toString("base64"))) : undefined;
    const r = await runClaude({ args, cwd: cell, env: process.env, timeoutMs: CALL_MINUTES * 60_000, cap, input });
    run.costUsd += r.costUsd;
    if (r.costEstimated) {
      run.costEstimated = true; // no recorded cost: counted at the cap, and its tokens and turns at 0
    } else {
      run.tokens.input += r.tokens.input;
      run.tokens.output += r.tokens.output;
      if (r.tokens.cacheRead !== null) run.tokens.cacheRead = (run.tokens.cacheRead ?? 0) + r.tokens.cacheRead;
      if (r.tokens.cacheCreation !== null) run.tokens.cacheCreation = (run.tokens.cacheCreation ?? 0) + r.tokens.cacheCreation;
      run.turns += r.turns;
    }
    run.subtype = r.subtype;
    run.isError = r.isError;
    if (r.sessionId) session = r.sessionId;
    const tail = r.stderrTail.trim() ? `; last stderr lines:\n${r.stderrTail}` : "; no stderr";
    if (r.timedOut) return { done: end("timeout", `call ${run.calls} passed ${CALL_MINUTES} minutes and was killed with its process group`) };
    if (r.json && r.subtype === "error_max_budget_usd") return { done: end("budget", `call ${run.calls} stopped at its budget cap ($${cap})`) };
    if (!r.json) return { done: end("model_error", `call ${run.calls}: the CLI printed no JSON (exit ${r.exitCode ?? r.signal ?? r.spawnError})${tail}`) };
    if (r.isError === true || r.exitCode !== 0) {
      const result = typeof r.result === "string" && r.result ? `: ${r.result.slice(0, 500)}` : "";
      return { done: end("model_error", `call ${run.calls}: the CLI reported an error (subtype ${r.subtype}, is_error ${r.isError}, exit ${r.exitCode})${result}${tail}`) };
    }
    if (!("structured_output" in r.json)) return { done: end("model_error", `call ${run.calls}: the CLI's JSON has no structured_output`) };
    return { answer: r.structuredOutput };
  }

  let generations = 0;
  /** `node <PHASE4_BUILD> <spec> <app> --ui <target>`, its output kept in build.<n>.log beside the spec. */
  async function generate(specFile) {
    const r = await spawnGroup(process.execPath, [buildScript, specFile, app, "--ui", target, ...(python ? ["--backend", "python"] : [])], { cwd: cell, env: generatorEnv(), timeoutMs: buildLimit * 60_000 });
    const output = `${r.stdout}${r.stderr}`;
    const log = `build.${generations++}.log`;
    writeFileSync(join(cell, log), output);
    if (r.stdoutCut) notes.push(`the generator's stdout passed its limit and was cut to its tail (${log}); stub paths printed before the cut may be missing`);
    const stubs = r.stdout.split("\n").map((l) => /^wrote stub: (.+)$/.exec(l.trimEnd())?.[1]).filter(Boolean);
    const problems = output.split("\n").filter((l) => l.startsWith("- ")).join("\n");
    const how = r.timedOut ? `it passed ${buildLimit} minutes and was killed with its process group`
      : r.spawnError ?? (r.exitCode === null ? `killed by ${r.signal}` : `exit ${r.exitCode}`);
    return { code: r.exitCode, timedOut: r.timedOut, how, output, stubs, problems };
  }
  // The failed items come first: the output's tail alone loses the name of the test that failed.
  const failed = (b) => `the generator failed (${b.how}):\n${[failureSummary(b.output), lastLines(b.output.trim() || "(no output)", 20)].filter(Boolean).join("\n")}`;
  /**
   * The signature of the last gate failure sent back to the model. A failure with the same signature after the model
   * changed its files is a repeat: the run ends then, so a failure the files do not own cannot spend the run's cost cap.
   */
  let lastGateSignature = null;
  const repeated = (b) => {
    const now = gateSignature(b.output);
    const same = lastGateSignature === now;
    lastGateSignature = now;
    return same;
  };
  const repeatReason = (b) => `the same gate failure came back after the model changed its files (retry ${run.retries} of ${MAX_RETRIES}), so no further call was made: a repeat means the failure is probably not in files the model can change. ${failed(b)}`;

  /**
   * SEEDED_PROMPT=book: the spec checker's warnings go back once. A revised spec the generator accepts replaces the
   * first; one it refuses or fails is dropped and the first is generated again. Null (the run goes on) unless that last
   * generation fails; a review call that fails is a note, never the run's end.
   */
  async function reviewRound(answer, request) {
    const found = await bookWarnings(answer, request);
    if (!found.lines.length) return null;
    const keep = run.spec;
    const c = await call(reviewPrompt(found), schema);
    if (c.done) { notes.push(`the review turn ended (${c.done.status}): ${c.done.reason}`); return null; }
    const b = await specAnswer(c.answer);
    if (b.code === 0) { collectStubs(b); notes.push(`review: the spec was revised after ${found.lines.length} warning(s)`); return null; }
    notes.push(`review: the revised spec was dropped (${b.how}); the spec before it was generated again`);
    run.spec = keep;
    const again = await generate(keep);
    return again.code === 0 ? null : end("gate_failed", failed(again));
  }

  let outcome = null;
  let stubs = [];
  let specCount = 0;
  /** The stubs a generation printed, read from the app and added to `stubs` (and to run.custom once that is set). */
  function collectStubs(b) {
    for (const p of b.stubs) {
      if (stubs.some((s) => s.path === p)) continue;
      const problem = stubPathProblem(p, app);
      if (problem) { notes.push(`stub ${problem}; not offered to the model`); continue; }
      let text;
      try {
        text = readFileSync(join(app, p), "utf8");
      } catch (e) {
        notes.push(`stub "${p}" was printed but could not be read (${e.code ?? e.message}); not offered to the model`);
        continue;
      }
      stubs.push({ path: p, text });
      if (Array.isArray(run.custom) && run.custom.length) run.custom.push({ path: p, written: false });
    }
  }
  /** One spec answer written as spec.<n>.json and generated; the generation's result. */
  async function specAnswer(answer) {
    const specFile = join(cell, `spec.${specCount++}.json`);
    writeFileSync(specFile, JSON.stringify(answer, null, 2) + "\n");
    run.spec = specFile;
    return generate(specFile);
  }
  // The spec: one call, then the validator's messages back, under the shared retry budget.
  let prompt = firstPrompt;
  while (!outcome) {
    const c = await call(prompt, schema);
    if (c.done) { outcome = c.done; break; }
    const b = await specAnswer(c.answer);
    if (b.timedOut) { outcome = end("gate_failed", failed(b)); break; }
    if (b.code === 2) {
      const problems = b.problems || b.output.trim();
      if (run.retries >= MAX_RETRIES) { outcome = end("spec_invalid", `the spec was still invalid after ${MAX_RETRIES} retries:\n${problems}`); break; }
      run.retries++;
      prompt = retryPrompt(problems);
      continue;
    }
    if (b.code !== 0) { outcome = end("gate_failed", failed(b)); break; }
    collectStubs(b);
    if (book) outcome = await reviewRound(c.answer, pack.request);
    break;
  }

  /**
   * The custom files: the stubs to the model, its files written over them, the app generated again. `offer` is the stubs
   * asked for (every one the first time; after a finish round, only the ones its revised spec added). Null when the files
   * are written and the gate passes, else the status and reason that end the run.
   */
  async function customFiles(offer) {
    for (const s of offer) if (!run.custom.some((e) => e.path === s.path)) run.custom.push({ path: s.path, written: false });
    let prompt = customPrompt(offer, appContext(app, offer, python));
    let askSpec = false; // the next call asks for the spec (after a custom-exports mismatch), not the files
    let specAsked = false; // a mismatch sends the spec back once; after that it is the files' to fix
    for (;;) {
      if (askSpec) {
        askSpec = false;
        const c = await call(prompt, schema);
        if (c.done) return c.done;
        const b = await specAnswer(c.answer);
        if (b.timedOut) { return end("gate_failed", failed(b)); }
        if (b.code === 0) break;
        const fixable = b.code === 2 || (b.code === 3 && !b.output.trimStart().startsWith("GATE FAILED (stepper validate)"));
        if (!fixable) { return end("gate_failed", failed(b)); }
        // The spec was what changed this time, so the same failure is not yet a repeat of the files' (it is noted).
        if (b.code === 3) repeated(b);
        if (run.retries >= MAX_RETRIES) {
          return end(b.code === 2 ? "spec_invalid" : "custom_failed", `still failing after ${MAX_RETRIES} retries: ${b.code === 2 ? b.problems || b.output.trim() : failed(b)}`);
        }
        run.retries++;
        if (b.code === 2) { askSpec = true; prompt = retryPrompt(b.problems || b.output.trim()); continue; }
        collectStubs(b);
        prompt = gatePrompt(gateOutput(b.output), stubs, appContext(app, stubs, python));
        continue;
      }
      const c = await call(prompt, files);
      if (c.done) return c.done;
      const given = c.answer && typeof c.answer === "object" && Array.isArray(c.answer.files) ? c.answer.files : null;
      if (!given) { return end("model_error", `call ${run.calls}: the custom-file answer has no files array`); }
      const seen = new Set();
      for (const f of given) {
        const path = f && typeof f.path === "string" ? f.path : JSON.stringify(f?.path ?? null);
        const entry = run.custom.find((e) => e.path === path);
        if (!entry) { notes.push(`not written: ${path} is not a stub the generator wrote`); continue; }
        if (typeof f.content !== "string") { notes.push(`not written: ${path} came without string content`); continue; }
        if (seen.has(path)) notes.push(`${path} was given twice in one answer; the last was written`);
        seen.add(path);
        writeFileSync(join(app, path), f.content);
        entry.written = true;
      }
      const b = await generate(run.spec);
      if (b.timedOut) { return end("gate_failed", failed(b)); }
      if (b.code === 0) break;
      // The stepper could not validate the checks this time (it passed the first generation): not the model's to fix.
      const stepperDown = b.output.trimStart().startsWith("GATE FAILED (stepper validate)");
      if (b.code === 3 && !stepperDown && run.custom.some((e) => e.written)) {
        if (repeated(b)) return end("custom_failed", repeatReason(b));
        if (run.retries >= MAX_RETRIES) { return end("custom_failed", `the gate still failed after ${MAX_RETRIES} retries: ${failed(b)}`); }
        run.retries++;
        if (!specAsked && b.output.trimStart().startsWith("GATE FAILED (custom exports)")) {
          specAsked = true;
          askSpec = true;
          prompt = mismatchPrompt(gateOutput(b.output));
          continue;
        }
        prompt = gatePrompt(gateOutput(b.output), stubs, appContext(app, stubs, python));
        continue;
      }
      return end("gate_failed", failed(b));
    }
    return null;
  }
  if (!outcome && stubs.length) outcome = await customFiles(stubs);

  /**
   * The finish gate: the built app is checked; the spec-owned failures go back to the model in the same session as one
   * message (at most fin.rounds times), the revised spec is generated again, and the gate looks again. The generator's
   * bugs and a person's custom code are recorded and never sent. Null when the run goes on as it was (a failed finish call
   * is a note, never the run's end), else the status and reason that end it: cost_capped, or a regeneration that failed.
   */
  async function finishPhase() {
    const api = finishApi();
    const record = run.finish = { rounds: 0, failuresByOwner: { spec: 0, generator: 0, custom: 0 }, costUsd: 0, ok: null };
    let chapterText = () => "";
    try { chapterText = (id) => bookApi().book(id); } catch { /* the book is optional here: chapters are then only named */ }
    /** call(), its cost counted into run.finish. */
    const finishCall = async (prompt, schemaText, images) => {
      const before = run.costUsd;
      try { return await call(prompt, schemaText, images); } finally { record.costUsd = round(record.costUsd + run.costUsd - before, 10); }
    };
    for (let n = 1; ; n++) {
      let spec;
      try { spec = JSON.parse(readFileSync(run.spec, "utf8")); } catch { spec = undefined; }
      const res = await api.finishGate(app, { round: n, outDir: join(cell, "finish"), ...(spec ? { spec } : {}) });
      if (!res.report) {
        record.error = (res.lines ?? []).join(" ");
        notes.push(`the finish gate did not run: ${record.error}`);
        return null;
      }
      writeFileSync(join(cell, `finish.${n}.json`), JSON.stringify(res.report, null, 2) + "\n");
      record.ok = res.report.ok;
      record.failuresByOwner = api.countByOwner(res.report.failures);
      if (n === 1) record.initialFailuresByOwner = record.failuresByOwner;
      const message = record.rounds < fin.rounds ? api.agentMessage(res.report, { images: fin.images, bookText: chapterText, chapterChars: 6000 }) : null;
      if (!message) {
        if (record.failuresByOwner.spec) notes.push(`finish: ${record.failuresByOwner.spec} spec-owned failure(s) remain after ${record.rounds} round(s)`);
        return null;
      }
      const keep = run.spec;
      const c = await finishCall(message.text, schema, message.images);
      if (c.done) {
        if (c.done.status === "cost_capped") return c.done;
        notes.push(`the finish round ended (${c.done.status}): ${c.done.reason}`);
        return null;
      }
      record.rounds++;
      let b = await specAnswer(c.answer);
      // The validator's messages go back under the shared retry budget, as for any spec.
      while (b.code === 2 && run.retries < MAX_RETRIES) {
        run.retries++;
        const again = await finishCall(retryPrompt(b.problems || b.output.trim()), schema);
        if (again.done) {
          if (again.done.status === "cost_capped") return again.done;
          break;
        }
        b = await specAnswer(again.answer);
      }
      if (b.code !== 0) {
        notes.push(`finish: the revised spec was dropped (${b.how}); the spec before it was generated again`);
        run.spec = keep;
        const back = await generate(keep);
        return back.code === 0 ? null : end("gate_failed", failed(back));
      }
      const had = stubs.length;
      collectStubs(b);
      if (stubs.length > had) {
        const o = await customFiles(stubs.slice(had));
        if (o) return o;
      }
    }
  }

  // The finish gate (FINISH_GATE=1): the built app is looked at, and what the spec can fix goes back to the model.
  if (!outcome && fin.on) outcome = await finishPhase();



  outcome ??= end("ok", "");
  run.status = outcome.status;
  run.reason = [outcome.reason, ...notes].filter(Boolean).join("\n");
  run.app = existsSync(app) ? app : null;
  run.costUsd = round(run.costUsd, 10);
  run.seconds = round((Date.now() - t0) / 1000, 1);
  writeFileSync(join(cell, "run.json"), JSON.stringify(run, null, 2) + "\n");
  if (run.reason) console.error(printable(run.reason));
  console.log(`seeded ${target} ${model}: ${run.status} retries=${run.retries} cost=${run.costUsd} seconds=${run.seconds}`);
  return 0;
}

async function main(argv) {
  if (argv.length !== 2 || argv.some((a) => a.startsWith("-"))) usage(`expected <target> <model>, got ${JSON.stringify(argv)}`);
  return runCell(argv[0], argv[1]);
}

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (e) => {
    if (e instanceof Usage) { console.error(e.message); process.exitCode = 2; return; }
    console.error(`run-seeded: ${e instanceof Error ? e.stack : e}`);
    process.exitCode = 1;
  },
);
