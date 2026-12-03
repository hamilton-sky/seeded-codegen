// Safe regeneration (spec.md § Story 3): decide, before anything is written, what a generation may write and
// delete in an app folder that may hold a previous generation and the person's own work, and refuse when any
// decision would lose a hand edit. planRegen only reads; applyRegen writes only a plan that refused nothing.
//
// The record is <outDir>/.codegen-manifest.json: every generated file the last run wrote, with its sha256. A file
// the manifest does not list is never written or deleted; custom files (each backend target's isCustomFile:
// *.custom.ts, *_custom.py) and paths in <outDir>/.codegen-keep are skipped entirely. --force changes only the two
// "listed and edited" outcomes. The custom-file rules come from the targets passed in (default: the registry).
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BackendTarget } from "./target";
import { TARGETS } from "./targets";

export const MANIFEST_FILE = ".codegen-manifest.json";
export const KEEP_FILE = ".codegen-keep";
const GENERATOR = "seeded-codegen";

/** A generated file's content: text (written as UTF-8) or bytes (the vendored tarball). */
export type Content = string | Uint8Array;

export type Refusal = { path: string; message: string };

export type RegenPlan = {
  /** Generated paths to write: absent, or listed and unedited, or (with --force) listed and edited. */
  write: string[];
  /** Listed paths the spec no longer produces, to delete: unedited, or (with --force) edited. */
  delete: string[];
  /** Paths that stop the run; nothing may be written or deleted while this is not empty. */
  refused: string[];
  /** Generated or listed paths left as they are: in .codegen-keep, or already equal to the new output. */
  kept: string[];
  /** One message per refused path: what is wrong and what the person can do. */
  refusals: Refusal[];
  /** Stub paths to write: custom files that do not exist yet and are not kept. */
  stubs: string[];
  /** Custom files on disk in a target's customDirs (src/server/*.custom.ts, server/*_custom.py) that no resource declares hooks or actions for any more. */
  notes: string[];
  /** Each path to write or delete -> the sha256 on disk when planned (null: absent); applyRegen rechecks it. */
  seen: Record<string, string | null>;
};

const sha256 = (content: Content): string => createHash("sha256").update(content).digest("hex");
/** The person's own code at any depth, by any target's rule: a TypeScript app's *.custom.ts, a Python app's *_custom.py. */
const isCustomOf = (targets: readonly BackendTarget[]) => (path: string): boolean => targets.some((t) => t.isCustomFile(path));
const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The manifest's text: generator and files, keys sorted, two-space JSON, trailing newline. */
export function manifestText(files: Record<string, string>): string {
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => byPath(a, b)));
  return `${JSON.stringify({ generator: GENERATOR, files: sorted }, null, 2)}\n`;
}

/** A path the manifest may name: relative, inside the app, `/`-separated, no empty, `.` or `..` segment. */
function safePath(path: string): boolean {
  return path !== "" && !path.startsWith("/") && !path.includes("\\") && path.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

const errorText = (e: unknown): string => (e as NodeJS.ErrnoException).code ?? (e as Error).message;

/**
 * The text of outDir/name, read without following a symlink: null when absent; an error when it is a symlink (it
 * could name another app's file, or a place outside the app), not a regular file, or cannot be read.
 */
function readOwnFile(outDir: string, name: string): { text: string | null } | { error: string } {
  const file = join(outDir, name);
  try {
    const st = lstatSync(file);
    if (st.isSymbolicLink()) return { error: `is a symlink, not a file of this app` };
    if (!st.isFile()) return { error: `cannot be read (${st.isDirectory() ? "EISDIR" : "not a regular file"})` };
    return { text: readFileSync(file, "utf8") };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { text: null };
    return { error: `cannot be read (${errorText(e)})` };
  }
}

/** The previous manifest's files; null when there is none; an error saying why when it cannot be used. */
export function readManifest(outDir: string): { files: Record<string, string> | null } | { error: string } {
  const own = readOwnFile(outDir, MANIFEST_FILE);
  if ("error" in own) return own;
  if (own.text === null) return { files: null };
  const text = own.text;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { error: `is not valid JSON (${(e as Error).message})` };
  }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObject(value)) return { error: `is not a JSON object` };
  if (value.generator !== GENERATOR) return { error: `has "generator" ${JSON.stringify(value.generator)}, not "${GENERATOR}"` };
  if (!isObject(value.files)) return { error: `has no "files" object of path to sha256` };
  const files: Record<string, string> = {};
  for (const [path, hash] of Object.entries(value.files)) {
    if (!safePath(path)) return { error: `lists ${JSON.stringify(path)}, which is not a relative path inside the app` };
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) return { error: `lists ${path} with ${JSON.stringify(hash)}, not a sha256 hex string` };
    files[path] = hash;
  }
  return { files };
}

/** The paths in .codegen-keep (one per line, trimmed; blank lines and # comments skipped); empty when absent. */
export function readKeep(outDir: string): { keep: Set<string> } | { error: string } {
  const own = readOwnFile(outDir, KEEP_FILE);
  if ("error" in own) return own;
  if (own.text === null) return { keep: new Set() };
  const lines = own.text.split(/\r?\n/).map((l) => l.trim());
  return { keep: new Set(lines.filter((l) => l !== "" && !l.startsWith("#"))) };
}

type OnDisk = { kind: "absent" } | { kind: "file"; hash: string } | { kind: "other"; why: string };

/** Why a folder between outDir and path is not a real folder (a symlink, a file), or null when none is. */
function parentProblem(outDir: string, path: string): string | null {
  const parts = path.split("/").slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const folder = parts.slice(0, i).join("/");
    try {
      const st = lstatSync(join(outDir, folder));
      if (st.isSymbolicLink()) return `is under ${folder}, which is a symlink`;
      if (!st.isDirectory()) return `is under ${folder}, which is not a folder`;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      return `is under ${folder}, which cannot be read (${errorText(e)})`;
    }
  }
  return null;
}

/** What is at outDir/path, following no symlink: neither the path itself nor any folder on the way to it. */
function onDisk(outDir: string, path: string): OnDisk {
  const file = join(outDir, path);
  const parent = parentProblem(outDir, path);
  if (parent !== null) return { kind: "other", why: parent };
  try {
    const st = lstatSync(file);
    if (!st.isFile()) return { kind: "other", why: st.isSymbolicLink() ? "is a symlink" : st.isDirectory() ? "is a folder" : "is not a regular file" };
    return { kind: "file", hash: sha256(readFileSync(file)) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { kind: "absent" };
    return { kind: "other", why: `cannot be read (${errorText(e)})` };
  }
}

/** The custom files on disk where each target's stubs go, one level deep: src/server/*.custom.ts and server/*_custom.py. */
function customFilesOnDisk(outDir: string, targets: readonly BackendTarget[]): string[] {
  const inFolder = (folder: string, target: BackendTarget): string[] => {
    try {
      return readdirSync(join(outDir, ...folder.split("/")), { withFileTypes: true })
        .filter((e) => e.isFile() && target.isCustomFile(`${folder}/${e.name}`))
        .map((e) => `${folder}/${e.name}`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT" || (e as NodeJS.ErrnoException).code === "ENOTDIR") return [];
      throw e;
    }
  };
  const found = new Set(targets.flatMap((t) => t.customDirs.flatMap((folder) => inFolder(folder, t))));
  return [...found].sort(byPath);
}

const KEEP_HINT = `list it in ${KEEP_FILE} to keep it as it is`;

/**
 * Decides per path what a generation of `files` (the rendered app, path -> content) into `outDir` does, given the
 * previous manifest, .codegen-keep and what is on disk. `stubs` are the custom files the spec asks for (path ->
 * stub text). Reads only; never writes.
 */
export function planRegen(
  outDir: string,
  files: ReadonlyMap<string, Content>,
  stubs: ReadonlyMap<string, string>,
  force: boolean,
  targets: readonly BackendTarget[] = TARGETS,
): RegenPlan {
  const isCustom = isCustomOf(targets);
  const plan: RegenPlan = { write: [], delete: [], refused: [], kept: [], refusals: [], stubs: [], notes: [], seen: {} };
  const refuse = (path: string, message: string): void => {
    plan.refused.push(path);
    plan.refusals.push({ path, message });
  };

  const manifest = readManifest(outDir);
  const keepFile = readKeep(outDir);
  if ("error" in manifest) {
    refuse(MANIFEST_FILE, `${MANIFEST_FILE} ${manifest.error}: fix it or remove it (--force does not apply; without it, every file at a generated path is refused as a first run into a used folder)`);
  }
  if ("error" in keepFile) refuse(KEEP_FILE, `${KEEP_FILE} ${keepFile.error}: fix it or remove it (--force does not apply)`);
  if ("error" in manifest || "error" in keepFile) return plan;
  const listed = manifest.files;
  const keep = keepFile.keep;
  const skipped = (path: string): boolean => isCustom(path) || keep.has(path) || path === KEEP_FILE || path === MANIFEST_FILE;

  for (const [path, content] of [...files].sort(([a], [b]) => byPath(a, b))) {
    if (skipped(path)) {
      if (keep.has(path)) plan.kept.push(path);
      continue;
    }
    const disk = onDisk(outDir, path);
    if (disk.kind !== "other") plan.seen[path] = disk.kind === "file" ? disk.hash : null;
    if (disk.kind === "absent") {
      plan.write.push(path);
    } else if (disk.kind === "other") {
      refuse(path, `${path} ${disk.why}, where the generator writes a file: remove or rename it, or ${KEEP_HINT} (--force does not apply)`);
    } else if (listed === null) {
      refuse(path, `${path} exists and there is no ${MANIFEST_FILE}, so this is a first generation into a used folder: remove or rename it, ${KEEP_HINT}, or generate into a new folder (--force does not apply)`);
    } else if (!(path in listed)) {
      refuse(path, `${path} exists but ${MANIFEST_FILE} does not list it, so the generator did not write it: remove or rename it, or ${KEEP_HINT} (--force does not apply)`);
    } else if (disk.hash === listed[path]) {
      plan.write.push(path);
    } else if (disk.hash === sha256(content)) {
      plan.kept.push(path);
    } else if (force) {
      plan.write.push(path);
    } else {
      refuse(path, `${path} was edited since the last generation: pass --force to overwrite it, or ${KEEP_HINT}`);
    }
  }

  for (const path of Object.keys(listed ?? {}).sort(byPath)) {
    if (files.has(path)) continue;
    if (skipped(path)) {
      if (keep.has(path)) plan.kept.push(path);
      continue;
    }
    const disk = onDisk(outDir, path);
    if (disk.kind === "absent") continue;
    if (disk.kind === "file") plan.seen[path] = disk.hash;
    if (disk.kind === "other") {
      refuse(path, `${path} ${disk.why}, where the last generation wrote a file the spec no longer produces: remove or rename it, or ${KEEP_HINT} (--force does not apply)`);
    } else if (disk.hash === listed![path] || force) {
      plan.delete.push(path);
    } else {
      refuse(path, `${path} was edited since the last generation and the spec no longer produces it: pass --force to delete it, or ${KEEP_HINT}`);
    }
  }

  for (const path of [...stubs.keys()].sort(byPath)) {
    if (keep.has(path)) continue;
    const parent = parentProblem(outDir, path);
    if (parent !== null) refuse(path, `${path} ${parent}: the stub would be written outside the app; replace it with a real folder, or ${KEEP_HINT} (--force does not apply)`);
    else if (onDisk(outDir, path).kind === "absent") plan.stubs.push(path);
  }
  plan.notes = customFilesOnDisk(outDir, targets).filter((p) => !stubs.has(p));
  return plan;
}

/**
 * Carries out a plan that refused nothing: writes the files to write, deletes the stale ones, writes each planned
 * stub only if it is still absent, and writes the new manifest (every generated path that is not skipped, with
 * the sha256 of the bytes now on disk, which are the new output's). Throws on a plan with refusals, and when a
 * path to write or delete is no longer what planRegen saw (checked for every path first, then again just before
 * each write or delete), so a file edited in between is never overwritten or deleted. When it throws after it has
 * written or deleted something, it first records those files in the manifest (written through a new file and a
 * rename, never through a symlink) and says so in the error, so running the same generation again finishes it.
 */
export function applyRegen(
  outDir: string,
  plan: RegenPlan,
  files: ReadonlyMap<string, Content>,
  stubs: ReadonlyMap<string, string>,
  targets: readonly BackendTarget[] = TARGETS,
): void {
  const isCustom = isCustomOf(targets);
  if (plan.refused.length) throw new Error(`applyRegen: the plan refused ${plan.refused.join(", ")}; nothing may be written`);
  const recheck = (path: string): void => {
    if (!(path in plan.seen)) throw new Error(`applyRegen: the plan has no record of ${path} as it was when planned; plan again`);
    const disk = onDisk(outDir, path);
    const now = disk.kind === "file" ? disk.hash : disk.kind === "absent" ? null : undefined;
    if (now !== plan.seen[path]) throw new Error(`applyRegen: ${path} changed since the plan was made; generate again`);
  };
  const recheckStub = (path: string): void => {
    const parent = parentProblem(outDir, path);
    if (parent !== null) throw new Error(`applyRegen: ${path} ${parent}; generate again`);
  };
  for (const path of [...plan.write, ...plan.delete]) recheck(path);
  for (const path of plan.stubs) recheckStub(path);
  const keepFile = readKeep(outDir);
  if ("error" in keepFile) throw new Error(`applyRegen: ${KEEP_FILE} ${keepFile.error}`);
  const put = (path: string, content: Content, flag?: string): void => {
    const file = join(outDir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, flag ? { flag } : undefined);
  };
  // The manifest is written to a new file beside it ("wx": never through a link, never over a file already there),
  // then renamed over it, which replaces a symlink at that name rather than writing where it points.
  const writeManifest = (listed: Record<string, string>): void => {
    mkdirSync(outDir, { recursive: true });
    const temp = join(outDir, `${MANIFEST_FILE}.${process.pid}.tmp`);
    writeFileSync(temp, manifestText(listed), { flag: "wx" });
    renameSync(temp, join(outDir, MANIFEST_FILE));
  };

  const written: string[] = [];
  const deleted: string[] = [];
  let stubsWritten = 0;
  try {
    for (const path of plan.write) {
      recheck(path);
      put(path, files.get(path)!);
      written.push(path);
    }
    for (const path of plan.delete) {
      recheck(path);
      rmSync(join(outDir, path));
      deleted.push(path);
    }
    for (const path of plan.stubs) {
      recheckStub(path);
      put(path, stubs.get(path)!, "wx");
      stubsWritten++;
    }
  } catch (e) {
    const done = written.length + deleted.length + stubsWritten;
    if (done === 0) throw e;
    // Stopped halfway: record what is now on disk, so the next run sees the files it wrote as its own (listed,
    // unedited) rather than refusing them as unlisted.
    let recorded: string;
    const previous = readManifest(outDir);
    if ("error" in previous) {
      recorded = `${MANIFEST_FILE} was not updated because it ${previous.error}: fix it or remove it, then run the same command again`;
    } else {
      const listed = { ...(previous.files ?? {}) };
      for (const path of deleted) delete listed[path];
      for (const path of written) listed[path] = sha256(files.get(path)!);
      try {
        writeManifest(listed);
        recorded = `${MANIFEST_FILE} now records them, so running the same command again finishes the generation`;
      } catch (w) {
        recorded = `${MANIFEST_FILE} could not be updated (${errorText(w)}), so the next run may refuse the files this one wrote`;
      }
    }
    throw new Error(`${(e as Error).message}; ${done} file(s) were already written or deleted before it stopped (${written.length} written, ${deleted.length} deleted, ${stubsWritten} stub(s)); ${recorded}`);
  }

  const listed: Record<string, string> = {};
  for (const [path, content] of files) {
    if (isCustom(path) || keepFile.keep.has(path) || path === KEEP_FILE || path === MANIFEST_FILE) continue;
    listed[path] = sha256(content);
  }
  writeManifest(listed);
}
