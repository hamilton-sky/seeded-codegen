// The layout check: every file in a generated app must be one of a few known kinds, so the generator, not an
// agent, owns the app's file layout. It reads the manifest that a generation writes (.codegen-manifest.json,
// see plans/escape-hatches/spec.md) and walks the app folder.
//
// A file is fine when it is:
// - generated: listed in the manifest, with the same sha256 on disk (a hand edit to it is a problem);
// - custom: any *.custom.ts (the person's code, written once as a stub and never overwritten);
// - kept: listed in .codegen-keep (a file the person says is theirs);
// - the manifest or .codegen-keep itself;
// - tool output under an ignored folder or name: node_modules/, dist/, drizzle/ (drizzle-kit owns it), .git/,
//   package-lock.json (npm writes it) and *.tsbuildinfo.
// Anything else is a stray file, and a manifest-listed file missing from disk is a problem too.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const MANIFEST = ".codegen-manifest.json";
export const KEEP = ".codegen-keep";

/** Top-level folders tools write into; nothing under them is checked. */
const IGNORED_DIRS = new Set(["node_modules", "dist", "drizzle", ".git"]);
/** Top-level files tools write. */
const IGNORED_FILES = new Set(["package-lock.json"]);

export type LayoutProblem =
  | { kind: "no-manifest" }
  | { kind: "bad-manifest"; why: string }
  | { kind: "edited"; path: string }
  | { kind: "missing"; path: string }
  | { kind: "stray"; path: string };

export type Manifest = { generator: string; files: Record<string, string> };

export const isCustom = (path: string): boolean => path.endsWith(".custom.ts");

/** Reads the manifest; a missing or unusable one is a problem, never treated as empty. */
export function readManifest(appDir: string): Manifest | LayoutProblem {
  const file = join(appDir, MANIFEST);
  if (!existsSync(file)) return { kind: "no-manifest" };
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { kind: "bad-manifest", why: `not valid JSON: ${(e as Error).message}` };
  }
  const v = value as Partial<Manifest> | null;
  const ok =
    typeof v === "object" && v !== null && !Array.isArray(v) &&
    typeof v.generator === "string" &&
    typeof v.files === "object" && v.files !== null && !Array.isArray(v.files) &&
    Object.values(v.files).every((h) => typeof h === "string" && /^[0-9a-f]{64}$/.test(h));
  if (!ok) return { kind: "bad-manifest", why: `expected {"generator": string, "files": {"<path>": "<sha256 hex>"}}` };
  return v as Manifest;
}

/** The paths in .codegen-keep: one app-relative path per line, `#` starts a comment, blank lines ignored. */
export function readKeep(appDir: string): Set<string> {
  const file = join(appDir, KEEP);
  if (!existsSync(file)) return new Set();
  return new Set(
    readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((line) => line.replace(/#.*/, "").trim())
      .filter(Boolean),
  );
}

/** Every file under appDir as an app-relative path with `/` separators, skipping the ignored folders and files. */
export function listAppFiles(appDir: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const rel = relative(appDir, full).split(sep).join("/");
      const top = !rel.includes("/");
      if (statSync(full).isDirectory()) {
        if (top && IGNORED_DIRS.has(name)) continue;
        walk(full);
      } else {
        if (top && IGNORED_FILES.has(name)) continue;
        if (name.endsWith(".tsbuildinfo")) continue;
        out.push(rel);
      }
    }
  };
  walk(appDir);
  return out;
}

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** All layout problems of the app folder, in a stable order. An empty list means the layout is clean. */
export function checkLayout(appDir: string): LayoutProblem[] {
  const manifest = readManifest(appDir);
  if ("kind" in manifest) return [manifest];
  const keep = readKeep(appDir);
  const problems: LayoutProblem[] = [];
  const onDisk = new Set(listAppFiles(appDir));
  for (const path of onDisk) {
    if (path === MANIFEST || path === KEEP || isCustom(path) || keep.has(path)) continue;
    const want = manifest.files[path];
    if (want === undefined) problems.push({ kind: "stray", path });
    else if (sha256(readFileSync(join(appDir, path))) !== want) problems.push({ kind: "edited", path });
  }
  for (const path of Object.keys(manifest.files).sort()) {
    if (!onDisk.has(path) && !keep.has(path)) problems.push({ kind: "missing", path });
  }
  return problems;
}

/** One model-readable `- ` line per problem, saying what is wrong and the way on. */
export function describe(problem: LayoutProblem): string {
  switch (problem.kind) {
    case "no-manifest":
      return `- ${MANIFEST} is missing: this folder was not written by the generator. Generate into it with build first.`;
    case "bad-manifest":
      return `- ${MANIFEST} cannot be used (${problem.why}). Fix or remove it and generate again.`;
    case "edited":
      return `- ${problem.path} is a generated file and was edited by hand. Change the spec instead, move the code to a *.custom.ts file, or list the path in ${KEEP} to own it.`;
    case "missing":
      return `- ${problem.path} is a generated file and is missing. Generate again to restore it.`;
    case "stray":
      return `- ${problem.path} is not generated, not a *.custom.ts file and not in ${KEEP}. Remove it, rename it to *.custom.ts, or list it in ${KEEP}.`;
  }
}
