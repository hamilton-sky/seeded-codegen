// The book's chapters as data: the hand-written files under book/chapters/*.md (front matter: id, order, title,
// read_when, keys, related, and optionally triggers and tokens), the chapters generated from the code (their meta is
// here, their text in generated.ts) and the recipes under book/recipes/.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { repoAsset } from "../shared/assets";

export const CHAPTER_DIR = repoAsset("book", "chapters");
export const RECIPE_DIR = repoAsset("book", "recipes");

export type ChapterKind = "hand" | "generated";

export type ChapterMeta = {
  id: string;
  order: number;
  title: string;
  read_when: string;
  keys: string[];
  triggers: string[];
  related: string[];
  /** The most tokens the served text may take (the drift test allows 10% over). */
  tokens?: number;
  kind: ChapterKind;
};

export type Chapter = ChapterMeta & { body: string };

export type RecipeMeta = { id: string; title: string; use_when: string; triggers: string[]; keys: string[] };
export type Recipe = RecipeMeta & { body: string; spec: unknown };

/** The words a chapter id may be spelled as. */
export const ALIASES: Record<string, string> = { "custom-code": "hooks", "custom": "hooks", "hook": "hooks", "style-and-theme": "style", "recipe": "recipes", toc: "contents", root: "contents", index: "contents" };

const list = (v: string | undefined): string[] =>
  v === undefined ? [] : v.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);

/** `---` front matter: `key: value` lines, arrays as `[a, b]` or `[a, b]` spanning one line. */
export function parseFrontMatter(text: string): { meta: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!m) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split("\n")) {
    const kv = /^([A-Za-z_]+):\s*(.*?)\s*(?:#.*)?$/.exec(line);
    if (kv) meta[kv[1]!] = kv[2]!.replace(/^(["'])(.*)\1$/, "$2");
  }
  return { meta, body: text.slice(m[0].length) };
}

/** A token estimate that is stable across machines: four characters to the token, as the design budgets by. */
export const tokenCount = (text: string): number => Math.ceil(text.length / 4);

/** Generated chapters and the ones that splice generated tables into prose are served from generated.ts. */
const GENERATED: Record<string, Omit<ChapterMeta, "id" | "kind">> = {
  "field-types": {
    order: 35,
    title: "Field types",
    read_when: "you choose between string, number, integer, boolean, a date, an email, a fixed list, long text, a moment, money, a web address, a phone number, a percent or tags",
    keys: ["type", "format", "values"],
    triggers: ["date", "email", "number", "whole number", "true or false", "yes or no", "one of", "choice", "list of", "long text", "notes", "description", "price", "amount", "count", "status", "type of"],
    related: ["fields", "limits", "mistakes"],
  },
  backends: {
    order: 150,
    title: "Backends",
    read_when: 'the request names Python or FastAPI, or a build says "does not render"',
    keys: [],
    triggers: ["python", "fastapi", "typescript", "node", "express", "backend", "does not render"],
    related: ["errors", "patches"],
  },
  recipes: {
    order: 170,
    title: "Recipes",
    read_when: "you want the sequence of steps for a common app shape",
    keys: [],
    triggers: ["recipe", "how do i", "example", "typical", "walk me through"],
    related: ["start-here", "mistakes"],
  },
  mistakes: {
    order: 180,
    title: "Common mistakes",
    read_when: "before you return a spec, or check_spec gave a warning",
    keys: [],
    triggers: ["mistake", "warning", "wrong screen"],
    related: ["errors", "start-here"],
  },
  errors: {
    order: 190,
    title: "Errors",
    read_when: "the build or check_spec returned a code you do not know",
    keys: [],
    triggers: ["error", "refused", "gate failed", "does not build"],
    related: ["mistakes", "patches", "backends"],
  },
  keys: {
    order: 210,
    title: "Spec keys",
    read_when: "you need to know whether a key exists, what it takes and which chapter explains it",
    keys: [],
    triggers: ["key", "schema", "property", "does the spec have"],
    related: ["start-here", "mistakes"],
  },
};

export const ROOT_ID = "contents";

let cache: Map<string, Chapter> | undefined;

/** A chapter from its file's text: its front matter over the generated chapter's defaults. */
export function parseChapter(id: string, text: string): Chapter {
  const { meta, body } = parseFrontMatter(text);
  const fallback = GENERATED[id];
  return {
    id,
    order: meta.order !== undefined ? Number(meta.order) : fallback?.order ?? 500,
    title: meta.title ?? fallback?.title ?? id,
    read_when: meta.read_when ?? fallback?.read_when ?? "",
    keys: meta.keys !== undefined ? list(meta.keys) : fallback?.keys ?? [],
    triggers: meta.triggers !== undefined ? list(meta.triggers) : fallback?.triggers ?? [],
    related: meta.related !== undefined ? list(meta.related) : fallback?.related ?? [],
    tokens: meta.tokens !== undefined ? Number(meta.tokens) : undefined,
    kind: "hand",
    body: body.trim(),
  };
}

/** Every chapter by id: the files, then the generated ones. */
export function chapters(): Map<string, Chapter> {
  if (cache) return cache;
  const out = new Map<string, Chapter>();
  if (existsSync(CHAPTER_DIR)) {
    for (const f of readdirSync(CHAPTER_DIR).filter((x) => x.endsWith(".md")).sort()) {
      const id = f.slice(0, -3);
      out.set(id, parseChapter(id, readFileSync(join(CHAPTER_DIR, f), "utf8")));
    }
  }
  for (const [id, meta] of Object.entries(GENERATED)) if (!out.has(id)) out.set(id, { id, ...meta, kind: "generated", body: "" });
  cache = out;
  return out;
}

/** Forget what was read (a test that writes chapter files). */
export function resetChapterCache(): void {
  cache = undefined;
  recipeCache = undefined;
}

/** Chapters in the order of the contents table. */
export function chapterList(): Chapter[] {
  return [...chapters().values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

let recipeCache: Map<string, Recipe> | undefined;

/** The recipes: book/recipes/<id>.md with front matter, and <id>.spec.json beside it. */
export function recipes(): Map<string, Recipe> {
  if (recipeCache) return recipeCache;
  const out = new Map<string, Recipe>();
  if (existsSync(RECIPE_DIR)) {
    for (const f of readdirSync(RECIPE_DIR).filter((x) => x.endsWith(".md")).sort()) {
      const id = f.slice(0, -3);
      const { meta, body } = parseFrontMatter(readFileSync(join(RECIPE_DIR, f), "utf8"));
      const specFile = join(RECIPE_DIR, `${id}.spec.json`);
      out.set(id, {
        id,
        title: meta.title ?? id,
        use_when: meta.use_when ?? "",
        triggers: list(meta.triggers),
        keys: list(meta.keys),
        body: body.trim(),
        spec: existsSync(specFile) ? JSON.parse(readFileSync(specFile, "utf8")) : undefined,
      });
    }
  }
  recipeCache = out;
  return out;
}
