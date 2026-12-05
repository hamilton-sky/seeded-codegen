// trial/phase4/HOUSE-STACK.md and trial/phase4/UI-CONTRACT.md, the two documents both arms of the phase 4 trial get
// word for word, checked against what they describe: every data-testid the generated stepper site's page objects
// use is in the contract, every package and script a --ui app's package.json has is in the stack brief with its
// exact version or command, and neither document names a target, a target's route or a target's testid.
// Everything is read from the sources at test time; nothing here lists a testid, a version or a target.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PACKAGE } from "./backend/render";
import { buildApiModel } from "./http/generate";
import { renderWeb } from "./web/render";

const repo = join(__dirname, "..");
const read = (...parts: string[]): string => readFileSync(join(repo, ...parts), "utf8");
const houseStack = (): string => read("trial", "phase4", "HOUSE-STACK.md");
const uiContract = (): string => read("trial", "phase4", "UI-CONTRACT.md");

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const lines = (text: string): string[] => text.split("\n");

// ---------- The testids the page objects use, as the contract writes them ----------

/**
 * The contract's placeholder for an interpolation, by the word in front of it: `<path>-filter-${f.name}` is a
 * field, `<path>-counter-${c.action}-input` an action. The first interpolation of a testid is always the path.
 */
const PLACEHOLDER_AFTER: Record<string, string> = { filter: "<field>", field: "<field>", counter: "<action>", action: "<action>", row: "<id>", nav: "<path>", count: "<path>", "state-<path>": "<state>", "total-<path>": "<aggregate>", latest: "<path>", state: "<path>", total: "<path>", "move-<id>": "<transition>", move: "<id>", card: "<id>", column: "<state>", tab: "<tab>" };

/** A testid template (`literal` and interpolated parts, in order) written with the contract's placeholders. */
function placeholders(parts: { literal: string; expr?: string }[], where: string): string {
  let out = "";
  let first = true;
  for (const { literal, expr } of parts) {
    out += literal;
    if (expr === undefined) continue;
    if (first && out === "") out += "<path>";
    else {
      const word = /([A-Za-z]+)-$/.exec(out)?.[1];
      // A second interpolation is named by the word and the placeholder before it: `home-total-<path>-` is an aggregate.
      const tail = /([A-Za-z]+-<[a-z]+>)-$/.exec(out)?.[1];
      const placeholder = (tail === undefined ? undefined : PLACEHOLDER_AFTER[tail]) ?? (word === undefined ? undefined : PLACEHOLDER_AFTER[word]);
      assert.ok(placeholder, `${where}: no contract placeholder for the interpolation {${expr}} after ${JSON.stringify(out)}; add one to UI-CONTRACT.md and to PLACEHOLDER_AFTER`);
      out += placeholder;
    }
    first = false;
  }
  return out;
}

/** Splits a template on its interpolations (`open` + expression + `}`). */
function splitTemplate(template: string, open: RegExp): { literal: string; expr?: string }[] {
  const parts: { literal: string; expr?: string }[] = [];
  const re = new RegExp(`${open.source}([^{}]*)\\}`, "g");
  let at = 0;
  for (const m of template.matchAll(re)) {
    parts.push({ literal: template.slice(at, m.index), expr: m[1]! });
    at = m.index + m[0].length;
  }
  parts.push({ literal: template.slice(at) });
  return parts;
}

/** Every testid template in src/web/render-stepper.ts: the argument of each testid(`...`) call. */
function renderStepperTestids(): string[] {
  const source = read("src", "web", "render-stepper.ts");
  return [...source.matchAll(/\btestid\(`([^`]*)`\)/g)].map((m) => placeholders(splitTemplate(m[1]!, /\$\{/), `render-stepper.ts testid(\`${m[1]}\`)`));
}

/**
 * Every `data-testid='...'` in src/web/stepper-site/*.py, its f-string fields turned into placeholders; and every
 * f-string that is only fields joined by dashed words (`f"{p}-row-"`, the prefix the rows' testids are matched
 * by), a trailing dash standing for one more field.
 */
function stepperSiteTestids(): string[] {
  const dir = join(repo, "src", "web", "stepper-site");
  const found: string[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".py")).sort()) {
    const source = readFileSync(join(dir, file), "utf8");
    for (const m of source.matchAll(/data-testid='([^']*)'/g)) found.push(placeholders(splitTemplate(m[1]!, /\{/), `${file} data-testid='${m[1]}'`));
    for (const m of source.matchAll(/f"(\{[^{}"]*\}(?:-(?:[A-Za-z]+|\{[^{}"]*\}))+-?)"/g)) {
      const template = m[1]!.endsWith("-") ? `${m[1]}{rest}` : m[1]!;
      found.push(placeholders(splitTemplate(template, /\{/), `${file} f"${m[1]}"`));
    }
  }
  return found;
}

test("the extraction finds the testids of both sources and writes them with the contract's placeholders", () => {
  const fromTs = renderStepperTestids();
  const fromPy = stepperSiteTestids();
  assert.ok(fromTs.length > 0, "render-stepper.ts should have testid(`...`) calls");
  assert.ok(fromPy.length > 0, "src/web/stepper-site/*.py should have data-testid='...' selectors");
  // The main navigation's ids (the menu button, a resource's link) belong to the app, not to a resource: `nav-<path>`.
  // So do the sign-in page's and the top bar's, in an app with real sign-in: `sign-in-*`, `sign-out`, `session-user`; with workspaces `workspace*`, with an audit log `history-*`.
  for (const id of [...fromTs, ...fromPy]) assert.match(id, /^(<path>-|nav-|home-|sign-in|sign-out$|session-|workspace|history-)/, `${id} should start with <path>-, nav-, home-, sign-in, sign-out, session-, workspace or history-`);
  assert.ok(fromTs.some((id) => id.includes("<field>")) && fromTs.some((id) => id.includes("<action>")), `placeholders: ${fromTs.join(", ")}`);
});

/** The first cell of every table row of the contract that is code: `| \`<path>-new\` | ...` gives `<path>-new`. */
const tableRowNames = (doc: string): Set<string> => new Set(lines(doc).flatMap((l) => /^\|\s*`([^`]+)`\s*\|/.exec(l)?.[1] ?? []));

test("every testid the stepper page objects use has its own row in UI-CONTRACT.md's testid table", () => {
  const rows = tableRowNames(uiContract());
  const ids = [...new Set([...renderStepperTestids(), ...stepperSiteTestids()])].sort();
  const missing = ids.filter((id) => !rows.has(id));
  assert.deepEqual(missing, [], "UI-CONTRACT.md should give each of these testids a row of its own (| `<testid>` | page | element |)");
});

// ---------- The packages and scripts of a --ui app ----------

/** The package.json renderWeb writes for a --ui app, from the first example spec (it does not depend on the spec). */
function uiPackage(): { dependencies: Record<string, string>; devDependencies: Record<string, string>; scripts: Record<string, string> } {
  const dir = join(repo, "examples", "http");
  const specFile = readdirSync(dir).filter((f) => f.endsWith(".spec.json")).sort()[0];
  assert.ok(specFile, "examples/http/ should hold a spec");
  const files = renderWeb(buildApiModel(JSON.parse(readFileSync(join(dir, specFile), "utf8"))), "app");
  return JSON.parse(files.get("package.json")!);
}

const PACKAGES = (): [string, { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; scripts: Record<string, string> }][] => [
  ["PACKAGE (the backend)", PACKAGE],
  ["the --ui package.json", uiPackage()],
];

/** A package name as a token of its own (not inside @types/<name> or <name>-dom). */
const pkgToken = (name: string): RegExp => new RegExp(`(?<![\\w@/.-])${esc(name)}(?![\\w/-])`);

test("HOUSE-STACK.md gives every dependency and dev dependency with its exact version", () => {
  const doc = houseStack();
  const missing: string[] = [];
  for (const [what, p] of PACKAGES()) {
    const deps = { ...p.dependencies, ...p.devDependencies };
    assert.ok(Object.keys(deps).length > 0, `${what} should have dependencies`);
    for (const [name, version] of Object.entries(deps)) {
      if (version.startsWith("file:")) {
        // A package installed from a file is named by that file (the tarball the run puts in vendor/).
        if (!doc.includes(basename(version.slice("file:".length)))) missing.push(`${what}: ${name} (${version})`);
      } else if (!lines(doc).some((l) => pkgToken(name).test(l) && l.includes(version))) missing.push(`${what}: ${name} ${version}`);
    }
  }
  assert.deepEqual(missing, [], "each package should appear on one line of HOUSE-STACK.md with its exact version");
});

test("HOUSE-STACK.md gives every script with its exact command", () => {
  const doc = houseStack();
  const missing: string[] = [];
  for (const [what, p] of PACKAGES()) {
    for (const [name, command] of Object.entries(p.scripts)) {
      const nameRe = new RegExp(`(?<![\\w:-])${esc(name)}(?![\\w:-])`);
      // As written, or as it reads inside a JSON string (quotes escaped).
      const forms = [command, JSON.stringify(command).slice(1, -1)];
      if (!lines(doc).some((l) => nameRe.test(l) && forms.some((f) => l.includes(f)))) missing.push(`${what}: ${name}: ${command}`);
    }
  }
  assert.deepEqual(missing, [], "each script should appear on one line of HOUSE-STACK.md with its exact command");
});

test("HOUSE-STACK.md says npm run build runs first, then npm start serves the built UI", () => {
  const doc = houseStack();
  const build = doc.indexOf("npm run build");
  assert.ok(build >= 0, "HOUSE-STACK.md should name `npm run build`");
  assert.ok(doc.indexOf("npm start", build) > build, "HOUSE-STACK.md should name `npm start` after `npm run build`");
  assert.ok(
    lines(doc).some((l) => /npm start/.test(l) && /\bserves?\b/.test(l) && /\bbuilt UI\b/i.test(l)),
    "one line of HOUSE-STACK.md should say `npm start` serves the built UI",
  );
});

// ---------- Neither document is target-specific (spec.md § Story 1) ----------

/** The wired targets: folders under targets/ holding a target.json and a workflows/ folder. */
function wiredTargets(): string[] {
  const dir = join(repo, "targets");
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "target.json")) && existsSync(join(dir, d.name, "workflows")))
    .map((d) => d.name)
    .sort();
}

/** Every resource path of a target's reference spec: targets/<t>/spec.json when present, else target.json's spec. */
function resourcePaths(t: string): string[] {
  const own = join(repo, "targets", t, "spec.json");
  const file = existsSync(own) ? own : join(repo, JSON.parse(read("targets", t, "target.json")).spec);
  return (JSON.parse(readFileSync(file, "utf8")).resources as { path: string }[]).map((r) => r.path);
}

function targetSpecificProblems(text: string): string[] {
  const names = wiredTargets();
  const paths = [...new Set(names.flatMap(resourcePaths))];
  assert.ok(names.length > 0 && paths.length > 0, "targets/ should hold wired targets with resource paths");
  const problems: string[] = [];
  // A target named like a UI word ("menu") is not named by `nav-menu-button`: a hyphen joins words, so it is no boundary.
  for (const n of names) if (new RegExp(`(?<![A-Za-z0-9_-])${esc(n)}(?![A-Za-z0-9_-])`, "i").test(text)) problems.push(`target name "${n}"`);
  for (const p of paths) {
    if (new RegExp(`/${esc(p)}(?![A-Za-z0-9-])`).test(text)) problems.push(`route "/${p}"`);
    if (new RegExp(`(?<![A-Za-z0-9-])${esc(p)}-`).test(text)) problems.push(`testid "${p}-"`);
  }
  return problems;
}

test("neither document names a target, a route or a testid built from a target's resource path", () => {
  assert.deepEqual(targetSpecificProblems(houseStack()), [], "HOUSE-STACK.md");
  assert.deepEqual(targetSpecificProblems(uiContract()), [], "UI-CONTRACT.md");
});

// ---------- The contract's examples are no target's (spec.md § Story 1) ----------

/** A wired target's reference spec: targets/<t>/spec.json when present, else target.json's spec. */
function referenceSpec(t: string): { resources?: { counters?: { action: string; input: string }[]; actions?: { name: string }[] }[] } {
  const own = join(repo, "targets", t, "spec.json");
  const file = existsSync(own) ? own : join(repo, JSON.parse(read("targets", t, "target.json")).spec);
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Every word the contract writes as code: inside inline code spans and fenced blocks. */
function codeWords(text: string): Set<string> {
  const fenced = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]!);
  const inline = [...text.replace(/```[^\n]*\n[\s\S]*?```/g, "").matchAll(/`([^`\n]+)`/g)].map((m) => m[1]!);
  return new Set([...inline, ...fenced].flatMap((s) => s.split(/[^A-Za-z0-9_]+/)).filter(Boolean));
}

test("UI-CONTRACT.md writes no target's counter action, counter input or custom action as code", () => {
  const names = new Map<string, string>();
  for (const t of wiredTargets()) {
    for (const r of referenceSpec(t).resources ?? []) {
      for (const c of r.counters ?? []) {
        names.set(c.action, `${t}'s counter action`);
        names.set(c.input, `${t}'s counter input`);
      }
      for (const a of r.actions ?? []) names.set(a.name, `${t}'s custom action`);
    }
  }
  assert.ok(names.size > 0, "the wired targets' reference specs should declare at least one counter or custom action");
  const words = codeWords(uiContract());
  const hits = [...names].filter(([n]) => words.has(n)).map(([n, what]) => `\`${n}\` (${what})`);
  assert.deepEqual(hits, [], `UI-CONTRACT.md writes these as code: ${hits.join(", ")}`);
});
