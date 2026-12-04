// The layout check: every file in a generated app must be one of a few known kinds, so the generator, not an
// agent, owns the app's file layout. It reads the manifest that a generation writes (.codegen-manifest.json,
// see plans/escape-hatches/spec.md) and walks the app folder.
//
// A file is fine when it is:
// - generated: listed in the manifest, with the same sha256 on disk (a hand edit to it is a problem);
// - custom: any *.custom.ts or *_custom.py (the person's code, written once as a stub and never overwritten);
// - kept: listed in .codegen-keep (a file the person says is theirs);
// - the manifest or .codegen-keep itself, and the tool state under .codegen/ (the applied spec, the migration history),
//   whose recorded migration files (drizzle/) must still be there and unedited;
// - tool output under an ignored folder or name (each backend target's `ignored`, the union of them all): for the
//   TypeScript target node_modules/, dist/, drizzle/ (drizzle-kit owns it), .git/, package-lock.json (npm writes it)
//   and *.tsbuildinfo; for the Python target .venv/, migrations/versions/ (Alembic owns it), .mypy_cache/,
//   .ruff_cache/, .pytest_cache/, and __pycache__/ and *.pyc at any depth.
// Anything else is a stray file, and a manifest-listed file missing from disk is a problem too. The rules come from
// the targets passed in (default: the registry, targets.ts).
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { historyProblems, readHistory } from "../migrate/drizzle";
import { KEEP_FILE, MANIFEST_FILE, readKeep, readManifest } from "./regen";
import type { BackendTarget } from "./target";
import { TARGETS } from "./targets";

export const MANIFEST = MANIFEST_FILE;
export const KEEP = KEEP_FILE;

export type LayoutProblem =
  | { kind: "no-manifest" }
  | { kind: "bad-manifest"; why: string }
  | { kind: "edited"; path: string }
  | { kind: "missing"; path: string }
  | { kind: "stray"; path: string }
  | { kind: "history"; line: string };

/** The union of the targets' tool output, as sets. */
function ignoredBy(targets: readonly BackendTarget[]) {
  const union = (key: keyof BackendTarget["ignored"]): Set<string> => new Set(targets.flatMap((t) => t.ignored[key]));
  return { dirs: union("dirs"), paths: union("paths"), files: union("files"), anyDepthDirs: union("anyDepthDirs"), suffixes: [...union("suffixes")] };
}

/** Every file under appDir as an app-relative path with `/` separators, skipping the targets' tool output. */
export function listAppFiles(appDir: string, targets: readonly BackendTarget[] = TARGETS): string[] {
  const ignored = ignoredBy(targets);
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      const rel = relative(appDir, full).split(sep).join("/");
      const top = !rel.includes("/");
      const st = lstatSync(full);
      if (st.isDirectory()) {
        if (top && ignored.dirs.has(name)) continue;
        if (ignored.paths.has(rel) || ignored.anyDepthDirs.has(name)) continue;
        walk(full);
      } else {
        if (top && ignored.files.has(name)) continue;
        if (ignored.suffixes.some((s) => name.endsWith(s))) continue;
        out.push(rel);
      }
    }
  };
  walk(appDir);
  return out;
}

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

/** All layout problems of the app folder, in a stable order. An empty list means the layout is clean. */
export function checkLayout(appDir: string, targets: readonly BackendTarget[] = TARGETS): LayoutProblem[] {
  const manifest = readManifest(appDir);
  if ("error" in manifest) return [{ kind: "bad-manifest", why: manifest.error }];
  if (manifest.files === null) return [{ kind: "no-manifest" }];
  const kept = readKeep(appDir);
  if ("error" in kept) return [{ kind: "bad-manifest", why: `${KEEP_FILE} ${kept.error}` }];
  const keep = kept.keep;
  const files = manifest.files;
  const problems: LayoutProblem[] = [];
  const onDisk = new Set(listAppFiles(appDir, targets));
  const isCustom = (path: string): boolean => targets.some((t) => t.isCustomFile(path));
  for (const path of onDisk) {
    if (path === MANIFEST || path === KEEP || isCustom(path) || keep.has(path)) continue;
    const want = files[path];
    if (want === undefined) problems.push({ kind: "stray", path });
    else if (sha256(readFileSync(join(appDir, path))) !== want) problems.push({ kind: "edited", path });
  }
  for (const path of Object.keys(files).sort()) {
    if (!onDisk.has(path) && !keep.has(path)) problems.push({ kind: "missing", path });
  }
  // The migrations are append-only history: .codegen/migration-history.json holds their hashes (see migrate/drizzle.ts).
  const recorded = readHistory(appDir);
  if (recorded !== null) for (const line of historyProblems(appDir, recorded)) problems.push({ kind: "history", line });
  return problems;
}

/**
 * One model-readable `- ` line per problem, saying what is wrong and the way on. A stray file is told to become a
 * custom file of the first target whose source extensions it has, else of the first target.
 */
export function describe(problem: LayoutProblem, targets: readonly BackendTarget[] = TARGETS): string {
  switch (problem.kind) {
    case "no-manifest":
      return `- ${MANIFEST} is missing: this folder was not written by the generator. Generate into it with build first.`;
    case "bad-manifest":
      return `- ${MANIFEST} or ${KEEP} cannot be used: ${problem.why}. Fix or remove it and generate again.`;
    case "edited":
      return `- ${problem.path} is a generated file and was edited by hand. Change the spec instead, move the code to a *.custom.ts file, or list the path in ${KEEP} to own it.`;
    case "missing":
      return `- ${problem.path} is a generated file and is missing. Generate again to restore it.`;
    case "history":
      return problem.line;
    case "stray": {
      const owner = targets.find((t) => t.sourceExtensions.some((e) => problem.path.endsWith(e))) ?? targets[0];
      if (owner === undefined) throw new Error(`describe: no backend target to name a custom-file pattern for the stray ${problem.path}`);
      const custom = owner.customPattern;
      return `- ${problem.path} is not generated, not a ${custom} file and not in ${KEEP}. Remove it, rename it to ${custom}, or list it in ${KEEP}.`;
    }
  }
}
