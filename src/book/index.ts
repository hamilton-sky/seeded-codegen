// The codegen book: book(id), chapterIds(), findTopic(q), checkSpec(spec) and promptPack(request). The same five
// functions are what the Phase 3 CLI, the MCP server and the seeded trial's prompt call; nothing here prints or exits.
// Chapters are markdown under book/chapters/ (hand-written, with generated tables spliced in by `<!-- gen:... -->`
// markers) or generated from the code (generated.ts); every spec example inside one is validated by book.test.ts.
import { type BuildArgs, validateChecks, type ValidateWorkflows } from "../backend/pipeline";
import { capabilityErrors } from "../backend/target";
import { DEFAULT_TARGET, targetById, TARGETS } from "../backend/targets";
import { type ApiSpec, specShapeErrors, validateHouseSpec } from "../http/spec";
import { buildApiModel } from "../model/api-model";
import { uiSpecErrors } from "../web/render";
import { type Chapter, ALIASES, chapterList, chapters, ROOT_ID, type Recipe, recipes, tokenCount } from "./chapters";
import {
  fiveRules,
  genBackends,
  genContents,
  genErrors,
  genFieldTypes,
  genKeysChapter,
  genKeysTable,
  genMistakes,
  genNow,
  genPitfalls,
  genRecipes,
  genStyleTables,
  recipeText,
  topRecipes,
} from "./generated";
import { classify, GATE_STEPS, type Issue, issueDef, ISSUES } from "./issues";
import { chapterForKey, KEY_DOCS, pathsForKey } from "./keys";
import { distance, LINTS, runLints } from "./lint";

export { chapterList, recipes, tokenCount } from "./chapters";
export { ISSUES, GATE_STEPS, classify, issueLine, pathOf, type Issue } from "./issues";
export { LINTS, runLints } from "./lint";
export { KEY_DOCS, schemaKeyRows } from "./keys";

// ---------- chapter text ----------

/** Fills the `<!-- gen:... -->` markers of a hand-written chapter. */
function splice(ch: Chapter, text: string): string {
  return text.replace(/<!--\s*gen:([a-z-]+)(?:\s+([^\s>]+))?\s*-->/g, (_m, name: string, arg: string | undefined) => {
    switch (name) {
      case "keys":
        return genKeysTable(arg ?? ch.id);
      case "pitfalls":
        return genPitfalls(arg ?? ch.id, text);
      case "five-rules":
        return fiveRules();
      case "style-tables":
        return genStyleTables();
      case "now":
        return genNow();
      default:
        return `(unknown generated part ${name})`;
    }
  });
}

/** What the book serves for a chapter that another package writes and has not merged yet. */
function standIn(ch: Chapter): string {
  return `# ${ch.title}

## What it is

_The full chapter ships with the package that adds these keys; until then this page lists the keys that exist today._ Read it when ${ch.read_when}.

## Keys

<!-- gen:keys ${ch.id} -->

## Pitfalls

<!-- gen:pitfalls ${ch.id} -->

## Related

${ch.related.map((r) => `\`${r}\``).join(" · ")}`;
}

const GENERATED_TEXT: Record<string, () => string> = {
  "field-types": genFieldTypes,
  backends: genBackends,
  recipes: genRecipes,
  mistakes: genMistakes,
  errors: genErrors,
  keys: genKeysChapter,
};

/** A chapter's served text. */
export function chapterText(ch: Chapter): string {
  if (ch.kind === "generated") return GENERATED_TEXT[ch.id]!();
  const text = ch.kind === "pending" ? standIn(ch) : ch.body;
  return splice(ch, text);
}

/** The ids `book()` opens: the root, every chapter, and `recipe/<id>` for each recipe. */
export function chapterIds(): string[] {
  return [ROOT_ID, ...chapterList().map((c) => c.id), ...[...recipes().keys()].map((r) => `recipe/${r}`)];
}

/** Up to `limit` ids for a name that opens nothing: ranked topics first, then the nearest spellings of a chapter, key, code or recipe. */
function suggestions(q: string, limit = 3): string[] {
  const out = findTopic(q, limit).map((t) => t.id);
  const name = q.trim().toLowerCase();
  const pool = [...chapters().keys(), ...[...recipes().keys()].map((r) => `recipe/${r}`), ...LINTS.map((l) => l.code), ...ISSUES.map((i) => i.code), ...Object.keys(KEY_DOCS).map((p) => p.split(".").pop()!)];
  const near = [...new Set(pool)]
    .map((id) => ({ id, d: distance(name, id.toLowerCase()) }))
    .filter((x) => x.d <= Math.max(2, Math.floor(name.length / 4)))
    .sort((a, b) => a.d - b.d || a.id.localeCompare(b.id))
    .map((x) => x.id);
  return [...new Set([...out, ...near])].slice(0, limit);
}

/** Resolves an id spelled in any of the ways `book` takes: chapter, alias, recipe, lint, error or schema key. */
export function resolve(id: string): { kind: "root" | "chapter" | "recipe" | "lint" | "issue" | "key" | "stepper"; id: string } | undefined {
  const raw = id.trim().replace(/^book\s+/, "");
  const q = raw.toLowerCase();
  if (q === "" || q === ROOT_ID || ALIASES[q] === ROOT_ID) return { kind: "root", id: ROOT_ID };
  if (q.startsWith("stepper:")) return { kind: "stepper", id: raw };
  const all = chapters();
  if (all.has(q)) return { kind: "chapter", id: q };
  if (ALIASES[q] && all.has(ALIASES[q]!)) return { kind: "chapter", id: ALIASES[q]! };
  const rec = q.replace(/^recipes?\//, "");
  if (q.startsWith("recipe/") && recipes().has(rec)) return { kind: "recipe", id: rec };
  if (LINTS.some((l) => l.code === q)) return { kind: "lint", id: q };
  if (issueDef(q) || GATE_STEPS.some((g) => g.code === q)) return { kind: "issue", id: q };
  if (recipes().has(q)) return { kind: "recipe", id: q };
  const key = raw.replace(/^resources(\[\])?\./, "").replace(/\[\]/g, "");
  if (KEY_DOCS[raw] || KEY_DOCS[`resources.${key}`] || pathsForKey(key).length) return { kind: "key", id: key };
  return undefined;
}

function lintText(code: string): string {
  const l = LINTS.find((x) => x.code === code)!;
  return `# lint ${l.code}\n\n- severity: ${l.severity}\n- what it catches: ${l.about}\n- fix: ${l.fixes}\n- read: \`book ${l.see}\`${l.request ? "\n- reads the request: pass it to check_spec" : ""}`;
}

function issueText(code: string): string {
  const g = GATE_STEPS.find((x) => x.code === code);
  if (g) return `# error ${g.code}\n\n- raised by: the gate step "${g.step}" (${g.backend})\n- usual cause: ${g.cause}\n- fix: ${g.fix}\n- read: \`book errors\``;
  const d = issueDef(code)!;
  return `# error ${d.code}\n\n- fires on: \`${d.re.source}\`\n- fix: ${d.fix}${d.exit && d.exit !== 2 ? `\n- exit code: ${d.exit}` : ""}\n- read: \`book ${d.see}\``;
}

function keyText(key: string): string {
  const paths = pathsForKey(key);
  const rows = paths.map((p) => `- \`${p}\`: ${KEY_DOCS[p]!.doc} (chapter \`${KEY_DOCS[p]!.chapter}\`)`).join("\n");
  const ch = chapterForKey(paths[0] ?? key);
  const chapter = ch && chapters().get(ch);
  return `# key ${key}\n\n${rows}\n\n---\n\n${chapter ? chapterText(chapter) : ""}`.trim();
}

/**
 * A chapter as markdown. No id (or `contents`) is the root page. A chapter id, an alias (`custom-code`), `recipe/<id>`,
 * a lint code, an error code or a key name (`whileParent`) works too. Never throws: an unknown id answers "# Not found"
 * with up to three suggestions.
 */
export function book(id?: string): string {
  const hit = resolve(id ?? "");
  if (!hit) {
    const q = String(id);
    const sug = suggestions(q);
    return `# Not found: ${q}\n\nNo chapter, key, code or recipe has that name.${sug.length ? ` Did you mean: ${sug.map((s) => `\`${s}\``).join(", ")}?` : ""} \`book\` opens the root page.`;
  }
  switch (hit.kind) {
    case "root":
      return genContents();
    case "chapter":
      return chapterText(chapters().get(hit.id)!);
    case "recipe":
      return recipeText(recipes().get(hit.id)!);
    case "lint":
      return lintText(hit.id);
    case "issue":
      return issueText(hit.id);
    case "key":
      return keyText(hit.id);
    case "stepper":
      return `# ${hit.id}\n\nThat is a chapter of the stepper's own book: run \`python stepper/main.py book ${hit.id.replace(/^stepper:/, "")}\` in the stepper checkout (STEPPER_DIR).`;
  }
}

// ---------- findTopic ----------

const STOP = new Set(["a", "an", "the", "to", "of", "for", "and", "or", "in", "on", "is", "are", "be", "it", "its", "that", "this", "with", "can", "can't", "cannot", "must", "should", "when", "i", "we", "my", "our", "how", "do", "does", "what", "which", "has", "have", "no", "not", "by", "at", "as", "from", "than", "then", "their", "they", "them", "each", "every", "any", "all"]);
const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
const toks = (s: string): string[] => norm(s).split(" ").filter((w) => w && !STOP.has(w));
const camelWords = (s: string): string[] => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[\s._-]+/).filter(Boolean);

export type Topic = { id: string; title: string; why: string; score: number };

/**
 * Ranked chapters, keys, codes and recipes for a few words, with no model: an exact id, key or code first; then the
 * trigger phrases of each chapter (the request's own words, "every night", "only a manager"); then word overlap with
 * titles, read-when lines and key names.
 */
export function findTopic(q: string, limit = 5): Topic[] {
  const query = norm(q);
  const words = toks(q);
  const out = new Map<string, Topic>();
  const add = (id: string, title: string, why: string, score: number): void => {
    if (score <= 0) return;
    const old = out.get(id);
    if (!old || old.score < score) out.set(id, { id, title, why, score: Math.round(score * 10) / 10 });
  };
  const hit = resolve(q);
  if (hit && hit.kind !== "root") {
    const title = hit.kind === "chapter" ? chapters().get(hit.id)!.title : hit.id;
    const keyCh = hit.kind === "key" ? chapterForKey(pathsForKey(hit.id)[0] ?? hit.id) : undefined;
    if (keyCh && chapters().has(keyCh)) add(keyCh, chapters().get(keyCh)!.title, `the key ${hit.id} is explained here`, 100);
    else add(hit.kind === "recipe" ? `recipe/${hit.id}` : hit.id, title, `exact ${hit.kind}`, 100);
  }
  const phraseScore = (phrase: string): number => {
    const p = norm(phrase);
    return p && ` ${query} `.includes(` ${p} `) ? 6 + 2 * p.split(" ").length : 0;
  };
  for (const ch of chapterList()) {
    let score = 0;
    const why: string[] = [];
    for (const t of ch.triggers) {
      const s = phraseScore(t);
      if (s) (score += s, why.push(`"${t}"`));
    }
    const text = new Set([...toks(ch.title), ...toks(ch.read_when), ...ch.keys.flatMap(camelWords), ...toks(ch.id.replace(/-/g, " "))]);
    const overlap = words.filter((w) => text.has(w));
    if (overlap.length) (score += overlap.length * 2, why.push(`words ${overlap.join(", ")}`));
    add(ch.id, ch.title, why.length ? `matches ${why.join("; ")}` : "", score);
  }
  for (const r of recipes().values()) {
    let score = r.triggers.reduce((n, t) => n + phraseScore(t), 0);
    const text = new Set([...toks(r.title), ...toks(r.use_when)]);
    score += words.filter((w) => text.has(w)).length * 1.5;
    add(`recipe/${r.id}`, r.title, "a recipe", score);
  }
  for (const p of Object.keys(KEY_DOCS)) {
    const last = p.split(".").pop()!;
    const kw = camelWords(last);
    if (kw.length && kw.every((w) => words.includes(w)) && kw.some((w) => w.length > 3)) add(last, `key ${p}`, `the key ${last}: ${KEY_DOCS[p]!.doc}`, 8);
  }
  for (const l of LINTS) {
    const hits = toks(l.code.replace(/_/g, " ")).filter((w) => words.includes(w)).length;
    add(l.code, `lint ${l.code}`, l.about, hits * 3);
  }
  const ranked = [...out.values()].sort((a, b) => b.score - a.score || Number(a.id.startsWith("recipe/")) - Number(b.id.startsWith("recipe/")) || a.id.localeCompare(b.id));
  return ranked.slice(0, limit);
}

// ---------- checkSpec ----------

export type CheckOptions = {
  request?: string;
  /** A backend id: the spec is refused when that backend cannot render a feature it uses. */
  backend?: string;
  /** Run the UI's own checks of the model (a reserved path, a page file clash). Default true. */
  ui?: boolean;
  /** A stepper checkout: the spec's checks are validated with it (also STEPPER_DIR). Without one only their shape is checked. */
  stepperDir?: string;
  /** A stand-in for the stepper (tests). */
  validateWorkflows?: ValidateWorkflows;
};

export type CheckResult = { ok: boolean; errors: Issue[]; warnings: Issue[]; info: Issue[] };

/**
 * The validators' errors (with codes, paths, fixes and chapters), then, only for a spec with no errors, the lint rules'
 * warnings and notes. Errors mean the build refuses the spec (exit 2); warnings and info never block a build.
 */
export async function checkSpec(spec: unknown, opts: CheckOptions = {}): Promise<CheckResult> {
  const as = (messages: string[]): Issue[] => messages.map((m) => classify(m, spec));
  let errors = as(specShapeErrors(spec));
  let model: ReturnType<typeof buildApiModel> | undefined;
  if (!errors.length) {
    try {
      errors = as(validateHouseSpec(spec as ApiSpec));
      if (!errors.length) model = buildApiModel(spec as ApiSpec);
    } catch (e) {
      errors = as([e instanceof Error ? e.message : String(e)]);
    }
  }
  const info: Issue[] = [];
  if (model && !errors.length) {
    if (opts.ui !== false) errors.push(...as(uiSpecErrors(model)));
    if (opts.backend !== undefined) {
      const target = targetById(opts.backend);
      if (!target) errors.push({ code: "backend_unknown", severity: "error", path: "", message: `The backend "${opts.backend}" is not one of ${TARGETS.map((t) => t.id).join(", ")}.`, fix: "pick a listed backend", see: "backends" });
      else errors.push(...as(capabilityErrors(model, target, { ui: opts.ui !== false }, TARGETS)));
    }
  }
  const checks = (spec as ApiSpec | undefined)?.checks;
  if (model && !errors.length && Array.isArray(checks) && checks.length) {
    const dir = opts.stepperDir ?? process.env.STEPPER_DIR;
    if (opts.validateWorkflows || dir) {
      const saved = process.env.STEPPER_DIR;
      try {
        if (opts.stepperDir) process.env.STEPPER_DIR = opts.stepperDir;
        const target = targetById(opts.backend ?? DEFAULT_TARGET.id) ?? DEFAULT_TARGET;
        const files = target.render(model, { ui: "app", checks, uiOptions: (spec as ApiSpec).ui });
        const args: BuildArgs = { specPath: "", outDir: "", ui: "app", target, force: false };
        const step = await validateChecks(files, spec as ApiSpec, args, opts.validateWorkflows);
        if (!step.ok) errors.push(...as([...step.stdout, ...step.stderr].map((l) => l.replace(/^- /, ""))));
      } catch (e) {
        info.push({ code: "checks_not_validated", severity: "info", path: "checks", message: `The checks could not be validated with the stepper: ${e instanceof Error ? e.message : String(e)}`, fix: "set STEPPER_DIR to a stepper checkout", see: "checks" });
      } finally {
        if (saved === undefined) delete process.env.STEPPER_DIR;
        else process.env.STEPPER_DIR = saved;
      }
    } else {
      info.push({ code: "checks_not_validated", severity: "info", path: "checks", message: "Only the shape of checks was checked: the stepper was not run.", fix: "set STEPPER_DIR (or --stepper-dir) to validate each step's block and params", see: "checks" });
    }
  }
  if (!errors.length && model) {
    const lints = runLints({ spec: spec as ApiSpec, model, request: opts.request });
    return { ok: true, errors, warnings: lints.filter((i) => i.severity === "warning"), info: [...lints.filter((i) => i.severity === "info"), ...info] };
  }
  return { ok: errors.length === 0, errors, warnings: [], info };
}

// ---------- promptPack ----------

const ALWAYS = ["start-here", "fields", "limits"];
const ROUTABLE = ["resources", "relations", "state-machines", "computed", "permissions", "jobs-webhooks", "hooks", "style", "layout", "copy", "checks", "field-types"];

/** Which chapters a draft spec's features call for (a spec that grew permissions pulls in `permissions`). */
export function draftFeatures(draft: unknown): string[] {
  const spec = draft as Partial<ApiSpec> | undefined;
  if (!spec || !Array.isArray(spec.resources)) return [];
  const f = new Set<string>();
  if (spec.auth || spec.resources.some((r) => r.permissions || r.owner)) f.add("permissions");
  if (spec.jobs?.length || spec.webhooks?.length) f.add("jobs-webhooks");
  if (spec.ui) f.add("style");
  if (spec.checks?.length) f.add("checks");
  for (const r of spec.resources) {
    if (r.stateMachine) f.add("state-machines");
    if (r.computed?.length || r.aggregates?.length) f.add("computed");
    if (r.hooks?.length || r.actions?.length) f.add("hooks");
    if (r.refs?.length) f.add("relations");
  }
  return [...f];
}

export type PromptPack = { text: string; chapters: string[]; tokens: number };

/**
 * The root page, `start-here`, `fields` and `limits` (always), up to four chapters routed from the request (and a draft
 * spec, if any) and the one best recipe, within `budget` tokens (default 15,000). Lowest-scoring routed chapters are
 * dropped first. `have` lists chapters already sent in the session, which are not sent twice.
 */
export function promptPack(request: string, opts: { budget?: number; draft?: unknown; have?: string[] } = {}): PromptPack {
  const budget = opts.budget ?? 15_000;
  const have = new Set(opts.have ?? []);
  const q = norm(request);
  const features = new Set(draftFeatures(opts.draft));
  const scored = ROUTABLE.map((id) => {
    const ch = chapters().get(id);
    if (!ch) return { id, score: 0 };
    let score = 0;
    for (const t of ch.triggers) {
      const p = norm(t);
      if (p && ` ${q} `.includes(` ${p} `)) score += 2 + p.split(" ").length * 0.5;
    }
    if (features.has(id)) score += 3;
    return { id, score };
  })
    .filter((x) => x.score > 0 && !have.has(x.id) && !ALWAYS.includes(x.id))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 4);
  const topRecipe = topRecipes(request, 1)[0];
  const matched = topRecipe && request ? topRecipe.triggers.some((t) => q.includes(norm(t))) : false;
  const recipe: Recipe | undefined = matched ? topRecipe : recipes().get("crud-basic");

  const section = (id: string): { id: string; text: string } => ({ id, text: id === ROOT_ID ? genContents(request) : id.startsWith("recipe/") ? recipeText(recipes().get(id.slice(7))!) : chapterText(chapters().get(id)!) });
  let routed = scored.map((s) => s.id);
  let withRecipe = recipe !== undefined && !have.has(`recipe/${recipe.id}`);
  const build = (): { id: string; text: string }[] => [
    ...(have.has(ROOT_ID) ? [] : [section(ROOT_ID)]),
    ...ALWAYS.filter((id) => !have.has(id) && chapters().has(id)).map(section),
    ...routed.map(section),
    ...(withRecipe ? [section(`recipe/${recipe!.id}`)] : []),
  ];
  let parts = build();
  const total = (): number => parts.reduce((n, p) => n + tokenCount(p.text) + 8, 0);
  while (total() > budget && (routed.length || withRecipe)) {
    if (routed.length) routed = routed.slice(0, -1);
    else withRecipe = false;
    parts = build();
  }
  const text = parts.map((p) => p.text).join("\n\n---\n\n");
  return { text, chapters: parts.map((p) => p.id), tokens: tokenCount(text) };
}

