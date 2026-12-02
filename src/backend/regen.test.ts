// planRegen / applyRegen over a temp folder: every spec.md § Edge cases row marked 03, each refusal both without
// and with --force (only the two "listed and edited" outcomes may change with it). Offline: no npm, no gate.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { applyRegen, KEEP_FILE, MANIFEST_FILE, manifestText, planRegen } from "./regen";

const sha = (b: string | Uint8Array): string => createHash("sha256").update(b).digest("hex");

function scratch(): string {
  const d = mkdtempSync(join(tmpdir(), "regen-test-"));
  process.on("exit", () => rmSync(d, { recursive: true, force: true }));
  return d;
}

function put(dir: string, files: Record<string, string>): void {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  }
}

/** path -> sha256 of every file under dir: to prove a refused run wrote and deleted nothing. */
function snapshot(dir: string): Record<string, string> {
  const snap: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      if (statSync(full).isDirectory()) walk(full);
      else snap[relative(dir, full)] = sha(readFileSync(full));
    }
  };
  if (existsSync(dir)) walk(dir);
  return snap;
}

const writeManifest = (dir: string, files: Record<string, string>): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, MANIFEST_FILE), manifestText(files));
};
const read = (dir: string, p: string): string => readFileSync(join(dir, p), "utf8");
const readManifestFiles = (dir: string): Record<string, string> => JSON.parse(read(dir, MANIFEST_FILE)).files;

const STUB = "src/server/note.custom.ts";
const STUB_TEXT = "// stub\nexport async function archive() {}\n";
const OLD = new Map<string, string>([
  ["package.json", '{"name":"notes"}\n'],
  ["src/server/note-router.ts", "// router v1\n"],
  ["src/shared/note.ts", "// shared v1\n"],
  ["src/server/tag-router.ts", "// tag router\n"],
  ["src/shared/tag.ts", "// tag shared\n"],
]);
/** The next spec: note-router and shared change, the Tag files are gone, package.json stays. */
const NEXT = new Map<string, string>([
  ["package.json", '{"name":"notes"}\n'],
  ["src/server/note-router.ts", "// router v2\n"],
  ["src/shared/note.ts", "// shared v2\n"],
]);
const STUBS = new Map([[STUB, STUB_TEXT]]);

/** A folder as a successful generation of OLD left it: files, stub and manifest. */
function generated(): string {
  const dir = join(scratch(), "app");
  const plan = planRegen(dir, OLD, STUBS, false);
  assert.deepEqual(plan.refused, [], "the first generation into an empty folder refuses nothing");
  applyRegen(dir, plan, OLD, STUBS);
  return dir;
}

const append = (dir: string, p: string, text: string): void => writeFileSync(join(dir, p), read(dir, p) + text);

/** Plans with and without --force and asserts both refuse the paths, and that planning touched nothing. */
function assertRefusedBoth(dir: string, files: Map<string, string>, paths: string[], what: string): void {
  const before = snapshot(dir);
  for (const force of [false, true]) {
    const plan = planRegen(dir, files, STUBS, force);
    for (const p of paths) assert.ok(plan.refused.includes(p), `${what}${force ? " with --force" : ""}: ${p} refused; got ${JSON.stringify(plan.refused)}`);
    assert.equal(plan.refusals.length, plan.refused.length, `${what}: one message per refused path`);
    assert.throws(() => applyRegen(dir, plan, files, STUBS), /refused/, `${what}: applyRegen must not run a refused plan`);
    assert.deepEqual(snapshot(dir), before, `${what}: nothing written or deleted`);
  }
}

const message = (plan: ReturnType<typeof planRegen>, p: string): string => plan.refusals.find((r) => r.path === p)?.message ?? "";

// ── First run (no manifest) ─────────────────────────────────────────────────────────────────────────────

test("no manifest and a folder that does not exist: writes every file, the stubs and the manifest", () => {
  const dir = join(scratch(), "app");
  const plan = planRegen(dir, OLD, STUBS, false);
  assert.deepEqual(plan.refused, []);
  assert.deepEqual([...plan.write].sort(), [...OLD.keys()].sort());
  assert.deepEqual(plan.delete, []);
  assert.deepEqual(plan.stubs, [STUB]);
  applyRegen(dir, plan, OLD, STUBS);
  for (const [p, text] of OLD) assert.equal(read(dir, p), text);
  assert.equal(read(dir, STUB), STUB_TEXT);
  const expected = Object.fromEntries([...OLD].map(([p, t]) => [p, sha(t)]).sort(([a], [b]) => (a! < b! ? -1 : 1)));
  assert.equal(read(dir, MANIFEST_FILE), `${JSON.stringify({ generator: "seeded-codegen", files: expected }, null, 2)}\n`,
    "the manifest: generator and files, keys sorted, two-space JSON, trailing newline");
});

test("no manifest and a folder holding only custom files, .codegen-keep and unrelated files: writes, leaves them", () => {
  const dir = join(scratch(), "app");
  const theirs = { [STUB]: "// mine\n", "src/server/other.custom.ts": "// mine too\n", [KEEP_FILE]: "# nothing\n", "NOTES.md": "notes\n" };
  put(dir, theirs);
  const plan = planRegen(dir, OLD, STUBS, false);
  assert.deepEqual(plan.refused, []);
  assert.deepEqual(plan.stubs, [], "an existing custom file is never written, whatever its content");
  applyRegen(dir, plan, OLD, STUBS);
  for (const [p, t] of Object.entries(theirs)) assert.equal(read(dir, p), t, `${p} untouched`);
  const listed = Object.keys(readManifestFiles(dir));
  assert.deepEqual(listed.sort(), [...OLD.keys()].sort(), "the manifest lists only the generated files");
});

test("no manifest and files at generated paths: refused listing every one, even with --force", () => {
  const dir = join(scratch(), "app");
  put(dir, { "package.json": '{"name":"mine"}\n', "src/shared/note.ts": "// shared v1\n", "NOTES.md": "x\n" });
  assertRefusedBoth(dir, OLD, ["package.json", "src/shared/note.ts"], "no manifest");
  const plan = planRegen(dir, OLD, STUBS, true);
  assert.deepEqual([...plan.refused].sort(), ["package.json", "src/shared/note.ts"], "only the clashing paths, even one with equal bytes");
  const m = message(plan, "package.json");
  for (const word of [/remove/i, /rename/i, /new folder/i, /\.codegen-keep/]) assert.match(m, word);
});

// ── A manifest that cannot be used ──────────────────────────────────────────────────────────────────────

test("a manifest that is not JSON, not the shape, or unreadable is refused naming it and why, even with --force", () => {
  const cases: [string, (d: string) => void, RegExp][] = [
    ["not JSON", (d) => writeFileSync(join(d, MANIFEST_FILE), '{"generator": "seeded-codegen", "files": {'), /not valid JSON/],
    ["files an array", (d) => writeFileSync(join(d, MANIFEST_FILE), '{"generator": "seeded-codegen", "files": ["package.json"]}\n'), /files/],
    ["wrong generator", (d) => writeFileSync(join(d, MANIFEST_FILE), '{"generator": 1, "files": {}}\n'), /generator/],
    ["not a sha256", (d) => writeFileSync(join(d, MANIFEST_FILE), '{"generator": "seeded-codegen", "files": {"package.json": "abc"}}\n'), /sha256/],
    ["a path outside the app", (d) => writeFileSync(join(d, MANIFEST_FILE), `{"generator": "seeded-codegen", "files": {"../outside.txt": "${sha("x")}"}}\n`), /\.\.\/outside\.txt/],
    ["an absolute path", (d) => writeFileSync(join(d, MANIFEST_FILE), `{"generator": "seeded-codegen", "files": {"/etc/hosts": "${sha("x")}"}}\n`), /\/etc\/hosts/],
    ["unreadable (a folder)", (d) => { rmSync(join(d, MANIFEST_FILE)); mkdirSync(join(d, MANIFEST_FILE)); }, /cannot be read/],
  ];
  for (const [why, breakIt, reason] of cases) {
    const dir = generated();
    breakIt(dir);
    assertRefusedBoth(dir, NEXT, [MANIFEST_FILE], `a manifest ${why}`);
    const plan = planRegen(dir, NEXT, STUBS, true);
    assert.deepEqual(plan.refused, [MANIFEST_FILE], `${why}: only the manifest is reported`);
    assert.match(message(plan, MANIFEST_FILE), reason, `${why}: the message says why`);
    assert.match(message(plan, MANIFEST_FILE), /fix it or remove it/, `${why}: the message says what to do`);
  }
});

// ── The manifest and .codegen-keep themselves: never read or written through a symlink ──────────────────

/** Plans with and without --force: only `name` refused (naming the symlink), applyRegen throws, the app untouched. */
function assertLinkRefused(dir: string, name: string, what: string): void {
  const files = readdirSync(dir).filter((n) => n !== name).sort();
  const entry = (n: string): unknown => (statSync(join(dir, n)).isDirectory() ? snapshot(join(dir, n)) : sha(readFileSync(join(dir, n))));
  const before = Object.fromEntries(files.map((n) => [n, entry(n)]));
  for (const force of [false, true]) {
    const plan = planRegen(dir, NEXT, STUBS, force);
    assert.deepEqual(plan.refused, [name], `${what}${force ? " with --force" : ""}: only ${name} refused`);
    assert.match(message(plan, name), /symlink/, `${what}: the message names the symlink`);
    assert.match(message(plan, name), /fix it or remove it/, `${what}: the message says what to do`);
    assert.throws(() => applyRegen(dir, plan, NEXT, STUBS), /refused/, `${what}: applyRegen must not run a refused plan`);
  }
  assert.ok(lstatSync(join(dir, name)).isSymbolicLink(), `${what}: the link itself left as it is`);
  assert.deepEqual(Object.fromEntries(files.map((n) => [n, entry(n)])), before, `${what}: nothing in the app written or deleted`);
}

test("a dangling manifest symlink is refused, even with --force, and nothing is created where it points", () => {
  const dir = generated();
  const outside = join(scratch(), "outside");
  mkdirSync(outside, { recursive: true });
  rmSync(join(dir, MANIFEST_FILE));
  symlinkSync(join(outside, "created.json"), join(dir, MANIFEST_FILE));
  assertLinkRefused(dir, MANIFEST_FILE, "a dangling manifest symlink");
  assert.deepEqual(readdirSync(outside), [], "nothing created outside the app");
});

test("a manifest symlink to another app's valid manifest is refused, even with --force, and that manifest is unchanged", () => {
  const dir = generated();
  const other = generated();
  const otherBefore = snapshot(other);
  rmSync(join(dir, MANIFEST_FILE));
  symlinkSync(join(other, MANIFEST_FILE), join(dir, MANIFEST_FILE));
  assertLinkRefused(dir, MANIFEST_FILE, "a manifest symlink to another app's");
  assert.deepEqual(snapshot(other), otherBefore, "the other app untouched");
});

test("a .codegen-keep symlink is refused, dangling or not, even with --force", () => {
  for (const dangling of [true, false]) {
    const dir = generated();
    const outside = join(scratch(), "outside");
    mkdirSync(outside, { recursive: true });
    if (!dangling) writeFileSync(join(outside, "keep"), "src/shared/note.ts\n");
    const outsideBefore = snapshot(outside);
    symlinkSync(join(outside, "keep"), join(dir, KEEP_FILE));
    assertLinkRefused(dir, KEEP_FILE, `a ${dangling ? "dangling " : ""}.codegen-keep symlink`);
    assert.deepEqual(snapshot(outside), outsideBefore, "nothing outside the app created or changed");
  }
});

test("applyRegen writes the manifest without following a symlink put in its place after planning", () => {
  const dir = generated();
  const outside = join(scratch(), "outside");
  mkdirSync(outside, { recursive: true });
  const plan = planRegen(dir, NEXT, STUBS, false);
  assert.deepEqual(plan.refused, []);
  rmSync(join(dir, MANIFEST_FILE));
  symlinkSync(join(outside, "created.json"), join(dir, MANIFEST_FILE));
  applyRegen(dir, plan, NEXT, STUBS);
  assert.deepEqual(readdirSync(outside), [], "nothing created outside the app");
  assert.ok(lstatSync(join(dir, MANIFEST_FILE)).isFile(), "the manifest is a regular file in the app");
  assert.deepEqual(readManifestFiles(dir), Object.fromEntries([...NEXT].map(([p, t]) => [p, sha(t)]).sort(([a], [b]) => (a! < b! ? -1 : 1))));
  assert.deepEqual(readdirSync(dir).filter((n) => n.startsWith(MANIFEST_FILE)), [MANIFEST_FILE], "no temporary file left behind");
});

// ── An apply that stops halfway ─────────────────────────────────────────────────────────────────────────

test("an apply that stops after writing says files were written, records them, and the same run again finishes", () => {
  for (const first of [true, false]) {
    const dir = first ? join(scratch(), "app") : generated();
    const files = new Map([...(first ? OLD : NEXT), ["src/shared/new.ts", "// new\n"]]);
    const stubs = new Map([...STUBS, ["src/server/other.custom.ts", "// other stub\n"]]);
    if (!first) rmSync(join(dir, STUB));
    const plan = planRegen(dir, files, stubs, false);
    assert.deepEqual(plan.refused, []);
    assert.deepEqual(plan.stubs, [STUB, "src/server/other.custom.ts"]);
    put(dir, { [STUB]: "// mine, written after planning\n" });
    assert.throws(() => applyRegen(dir, plan, files, stubs), (e: Error) => {
      assert.match(e.message, new RegExp(STUB.replace(/[.]/g, "\\.")), "names the path that stopped it");
      assert.match(e.message, /already written/, "says some files were written");
      assert.match(e.message, /again/, "says how to finish");
      return true;
    });
    assert.equal(read(dir, STUB), "// mine, written after planning\n", "the person's file kept");
    const again = planRegen(dir, files, stubs, false);
    assert.deepEqual(again.refused, [], `${first ? "first run" : "regeneration"}: the same run again refuses nothing`);
    applyRegen(dir, again, files, stubs);
    for (const [p, t] of files) assert.equal(read(dir, p), t);
    assert.equal(read(dir, "src/server/other.custom.ts"), "// other stub\n");
    assert.deepEqual(readManifestFiles(dir), Object.fromEntries([...files].map(([p, t]) => [p, sha(t)]).sort(([a], [b]) => (a! < b! ? -1 : 1))));
  }
});

// ── With a manifest ─────────────────────────────────────────────────────────────────────────────────────

test("listed and unedited files are overwritten, unedited stale ones deleted, the manifest rewritten", () => {
  const dir = generated();
  const plan = planRegen(dir, NEXT, STUBS, false);
  assert.deepEqual(plan.refused, []);
  assert.deepEqual([...plan.write].sort(), [...NEXT.keys()].sort());
  assert.deepEqual([...plan.delete].sort(), ["src/server/tag-router.ts", "src/shared/tag.ts"]);
  applyRegen(dir, plan, NEXT, STUBS);
  for (const [p, t] of NEXT) assert.equal(read(dir, p), t);
  for (const p of plan.delete) assert.equal(existsSync(join(dir, p)), false, `${p} deleted`);
  assert.deepEqual(readManifestFiles(dir), Object.fromEntries([...NEXT].map(([p, t]) => [p, sha(t)]).sort(([a], [b]) => (a! < b! ? -1 : 1))));
});

test("a generated path that is not on disk is created", () => {
  const dir = generated();
  rmSync(join(dir, "src/shared/note.ts"));
  const plan = planRegen(dir, NEXT, STUBS, false);
  assert.ok(plan.write.includes("src/shared/note.ts"));
  applyRegen(dir, plan, NEXT, STUBS);
  assert.equal(read(dir, "src/shared/note.ts"), NEXT.get("src/shared/note.ts"));
});

test("a listed file edited since the last run is refused naming --force and .codegen-keep; --force overwrites it", () => {
  const dir = generated();
  append(dir, "src/server/note-router.ts", "// my edit\n");
  const before = snapshot(dir);
  const plan = planRegen(dir, NEXT, STUBS, false);
  assert.deepEqual(plan.refused, ["src/server/note-router.ts"]);
  assert.match(message(plan, "src/server/note-router.ts"), /--force/);
  assert.match(message(plan, "src/server/note-router.ts"), /\.codegen-keep/);
  assert.throws(() => applyRegen(dir, plan, NEXT, STUBS), /refused/);
  assert.deepEqual(snapshot(dir), before, "nothing written or deleted");
  const forced = planRegen(dir, NEXT, STUBS, true);
  assert.deepEqual(forced.refused, []);
  assert.ok(forced.write.includes("src/server/note-router.ts"));
  applyRegen(dir, forced, NEXT, STUBS);
  assert.equal(read(dir, "src/server/note-router.ts"), NEXT.get("src/server/note-router.ts"));
});

test("a listed file edited to equal the new output is left as it is and listed in the new manifest", () => {
  const dir = generated();
  writeFileSync(join(dir, "src/shared/note.ts"), NEXT.get("src/shared/note.ts")!);
  for (const force of [false, true]) {
    const plan = planRegen(dir, NEXT, STUBS, force);
    assert.deepEqual(plan.refused, []);
    assert.ok(!plan.write.includes("src/shared/note.ts"), "not written");
    assert.ok(plan.kept.includes("src/shared/note.ts"), "left as it is");
  }
  applyRegen(dir, planRegen(dir, NEXT, STUBS, false), NEXT, STUBS);
  assert.equal(readManifestFiles(dir)["src/shared/note.ts"], sha(NEXT.get("src/shared/note.ts")!));
});

test("a file at a generated path the manifest does not list is refused, even with --force and equal bytes", () => {
  for (const bytes of ["// mine\n", NEXT.get("src/shared/note.ts")!]) {
    const dir = generated();
    const files = readManifestFiles(dir);
    delete files["src/shared/note.ts"];
    writeManifest(dir, files);
    writeFileSync(join(dir, "src/shared/note.ts"), bytes);
    assertRefusedBoth(dir, NEXT, ["src/shared/note.ts"], "an unlisted file");
    const plan = planRegen(dir, NEXT, STUBS, true);
    assert.deepEqual(plan.refused, ["src/shared/note.ts"], "only that path");
    const m = message(plan, "src/shared/note.ts");
    for (const word of [/remove/i, /rename/i, /\.codegen-keep/]) assert.match(m, word);
  }
});

test("a generated path holding a folder or a symlink is refused, even with --force", () => {
  for (const make of [
    (d: string) => { rmSync(join(d, "src/shared/note.ts")); mkdirSync(join(d, "src/shared/note.ts")); },
    (d: string) => { rmSync(join(d, "src/shared/note.ts")); symlinkSync(join(d, "package.json"), join(d, "src/shared/note.ts")); },
  ]) {
    const dir = generated();
    make(dir);
    assertRefusedBoth(dir, NEXT, ["src/shared/note.ts"], "not a regular file");
  }
});

// ── Symlinked folders inside the app: nothing may be written or deleted through one ──────────────────────

test("a listed stale path under a symlinked folder is refused, even with --force, and nothing outside is touched", () => {
  const dir = generated();
  const outside = join(scratch(), "outside");
  put(outside, { "victim.txt": "victim\n", "other.txt": "other\n" });
  symlinkSync(outside, join(dir, "link"));
  const listed = readManifestFiles(dir);
  writeManifest(dir, { ...listed, "link/victim.txt": sha("not the victim\n"), "link/other.txt": sha("other\n") });
  const outsideBefore = snapshot(outside);
  assertRefusedBoth(dir, NEXT, ["link/victim.txt", "link/other.txt"], "a stale path under a symlinked folder");
  assert.match(message(planRegen(dir, NEXT, STUBS, true), "link/other.txt"), /symlink/);
  assert.deepEqual(snapshot(outside), outsideBefore, "nothing outside the app deleted");
});

test("a generated path under a symlinked folder is refused, listed or new, even with --force", () => {
  const dir = generated();
  const outside = join(scratch(), "outside");
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, "note.ts"), read(dir, "src/shared/note.ts"));
  rmSync(join(dir, "src/shared"), { recursive: true });
  symlinkSync(outside, join(dir, "src/shared"));
  const files = new Map([...NEXT, ["src/shared/new.ts", "// new\n"]]);
  const outsideBefore = snapshot(outside);
  assertRefusedBoth(dir, files, ["src/shared/note.ts", "src/shared/new.ts"], "a generated path under a symlinked folder");
  assert.deepEqual(snapshot(outside), outsideBefore, "nothing outside the app written");
});

test("a stub under a symlinked folder is refused, even with --force", () => {
  const dir = join(scratch(), "app");
  const outside = join(scratch(), "outside");
  mkdirSync(outside, { recursive: true });
  mkdirSync(join(dir, "src"), { recursive: true });
  symlinkSync(outside, join(dir, "src/server"));
  assertRefusedBoth(dir, new Map([["package.json", "{}\n"]]), [STUB], "a stub under a symlinked folder");
  assert.deepEqual(readdirSync(outside), [], "no stub written outside the app");
});

test("a file under a parent that is a file, not a folder, is refused", () => {
  const dir = generated();
  rmSync(join(dir, "src/shared"), { recursive: true });
  writeFileSync(join(dir, "src/shared"), "a file\n");
  assertRefusedBoth(dir, NEXT, ["src/shared/note.ts"], "a parent that is a file");
});

// ── A file changed between planning and applying ────────────────────────────────────────────────────────

test("a file edited after planning is not overwritten or deleted: applyRegen throws naming it and writes nothing", () => {
  for (const [path, why] of [["src/server/note-router.ts", "a write"], ["src/shared/tag.ts", "a delete"], ["src/shared/new.ts", "a new file"]] as const) {
    const dir = generated();
    const files = new Map([...NEXT, ["src/shared/new.ts", "// new\n"]]);
    const plan = planRegen(dir, files, STUBS, false);
    assert.deepEqual(plan.refused, []);
    put(dir, { [path]: "// edited after planning\n" });
    const before = snapshot(dir);
    assert.throws(() => applyRegen(dir, plan, files, STUBS), new RegExp(path.replace(/[.]/g, "\\.")), `${why}: throws naming ${path}`);
    assert.deepEqual(snapshot(dir), before, `${why}: nothing written or deleted`);
  }
});

// ── Stale files (the spec no longer produces them) ──────────────────────────────────────────────────────

test("an edited stale file is refused; --force deletes it", () => {
  const dir = generated();
  append(dir, "src/shared/tag.ts", "// mine\n");
  const before = snapshot(dir);
  const plan = planRegen(dir, NEXT, STUBS, false);
  assert.deepEqual(plan.refused, ["src/shared/tag.ts"]);
  assert.match(message(plan, "src/shared/tag.ts"), /--force/);
  assert.match(message(plan, "src/shared/tag.ts"), /\.codegen-keep/);
  assert.deepEqual(snapshot(dir), before);
  const forced = planRegen(dir, NEXT, STUBS, true);
  assert.deepEqual(forced.refused, []);
  assert.ok(forced.delete.includes("src/shared/tag.ts"));
  applyRegen(dir, forced, NEXT, STUBS);
  assert.equal(existsSync(join(dir, "src/shared/tag.ts")), false);
  assert.ok(!("src/shared/tag.ts" in readManifestFiles(dir)));
});

test("a listed file already gone from disk is dropped from the manifest, and not written again", () => {
  const dir = generated();
  rmSync(join(dir, "src/server/tag-router.ts"));
  const plan = planRegen(dir, NEXT, STUBS, false);
  assert.deepEqual(plan.refused, []);
  assert.ok(!plan.delete.includes("src/server/tag-router.ts"));
  applyRegen(dir, plan, NEXT, STUBS);
  assert.equal(existsSync(join(dir, "src/server/tag-router.ts")), false);
  assert.ok(!("src/server/tag-router.ts" in readManifestFiles(dir)));
});

test("nothing on disk outside the generated and listed paths is ever planned", () => {
  const dir = generated();
  put(dir, { "NOTES.md": "x\n", "src/extra/mine.ts": "// mine\n", "drizzle/0000_init.sql": "--\n" });
  const plan = planRegen(dir, NEXT, STUBS, true);
  for (const p of ["NOTES.md", "src/extra/mine.ts", "drizzle/0000_init.sql"]) {
    assert.ok(![...plan.write, ...plan.delete, ...plan.refused, ...plan.kept].includes(p), `${p} not planned`);
  }
  applyRegen(dir, plan, NEXT, STUBS);
  assert.equal(read(dir, "NOTES.md"), "x\n");
  assert.equal(read(dir, "src/extra/mine.ts"), "// mine\n");
});

// ── .codegen-keep ───────────────────────────────────────────────────────────────────────────────────────

test("a path in .codegen-keep is never written or deleted, even with --force, and never in the manifest", () => {
  const dir = generated();
  append(dir, "src/server/note-router.ts", "// kept edit\n");
  append(dir, "src/shared/tag.ts", "// kept stale edit\n");
  writeFileSync(join(dir, KEEP_FILE), "# mine\n\n  src/server/note-router.ts  \nsrc/shared/tag.ts\n");
  const keepText = read(dir, KEEP_FILE);
  const before = snapshot(dir);
  for (const force of [false, true]) {
    const plan = planRegen(dir, NEXT, STUBS, force);
    assert.deepEqual(plan.refused, []);
    for (const p of ["src/server/note-router.ts", "src/shared/tag.ts"]) {
      assert.ok(!plan.write.includes(p) && !plan.delete.includes(p), `${p} neither written nor deleted`);
      assert.ok(plan.kept.includes(p), `${p} kept`);
    }
  }
  applyRegen(dir, planRegen(dir, NEXT, STUBS, true), NEXT, STUBS);
  for (const p of ["src/server/note-router.ts", "src/shared/tag.ts", KEEP_FILE]) assert.equal(snapshot(dir)[p], before[p], `${p} untouched`);
  assert.equal(read(dir, KEEP_FILE), keepText);
  const listed = readManifestFiles(dir);
  for (const p of ["src/server/note-router.ts", "src/shared/tag.ts", KEEP_FILE, MANIFEST_FILE, STUB]) assert.ok(!(p in listed), `${p} not in the manifest`);
  assert.equal(existsSync(join(dir, "src/server/tag-router.ts")), false, "the run went ahead: the unkept stale file is deleted");
});

test("a kept stub path is not written even when absent", () => {
  const dir = join(scratch(), "app");
  put(dir, { [KEEP_FILE]: `${STUB}\n` });
  const plan = planRegen(dir, OLD, STUBS, false);
  assert.deepEqual(plan.stubs, []);
  applyRegen(dir, plan, OLD, STUBS);
  assert.equal(existsSync(join(dir, STUB)), false);
});

test("a .codegen-keep that cannot be read is refused naming it, even with --force", () => {
  const dir = generated();
  mkdirSync(join(dir, KEEP_FILE));
  assertRefusedBoth(dir, NEXT, [KEEP_FILE], "an unreadable .codegen-keep");
});

// ── Custom files ────────────────────────────────────────────────────────────────────────────────────────

test("--force with a custom file that differs from its stub leaves it untouched", () => {
  const dir = generated();
  writeFileSync(join(dir, STUB), "// my rules\n");
  const plan = planRegen(dir, NEXT, STUBS, true);
  assert.deepEqual(plan.refused, []);
  assert.deepEqual(plan.stubs, []);
  applyRegen(dir, plan, NEXT, STUBS);
  assert.equal(read(dir, STUB), "// my rules\n");
});

test("the spec adds a hook while the custom file exists without it: the file is untouched (the gate's tsc names it)", () => {
  const dir = generated();
  const mine = read(dir, STUB);
  const plan = planRegen(dir, NEXT, new Map([[STUB, "// a stub with beforeCreate and archive\n"]]), true);
  assert.deepEqual(plan.stubs, []);
  applyRegen(dir, plan, NEXT, STUBS);
  assert.equal(read(dir, STUB), mine);
});

test("a custom file whose resource no longer declares hooks or actions is left as it is and noted", () => {
  const dir = generated();
  const mine = read(dir, STUB);
  const plan = planRegen(dir, NEXT, new Map(), true);
  assert.deepEqual(plan.notes, [STUB]);
  applyRegen(dir, plan, NEXT, new Map());
  assert.equal(read(dir, STUB), mine);
  const listed = planRegen(dir, NEXT, STUBS, false);
  assert.deepEqual(listed.notes, [], "no note while the resource still declares them");
});

test("a custom file the manifest lists (written by hand into it) is still never touched", () => {
  const dir = generated();
  const files = readManifestFiles(dir);
  files[STUB] = sha(read(dir, STUB));
  writeManifest(dir, files);
  const plan = planRegen(dir, NEXT, new Map(), true);
  assert.ok(![...plan.write, ...plan.delete, ...plan.refused].includes(STUB));
  applyRegen(dir, plan, NEXT, new Map());
  assert.ok(existsSync(join(dir, STUB)));
  assert.ok(!(STUB in readManifestFiles(dir)));
});

// ── Bytes, second runs ──────────────────────────────────────────────────────────────────────────────────

test("binary content (the vendored tarball) is a generated path like the others", () => {
  const dir = join(scratch(), "app");
  const tgz = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0x00, 0x80]);
  const files = new Map<string, string | Uint8Array>([...OLD, ["vendor/pfu.tgz", tgz]]);
  applyRegen(dir, planRegen(dir, files, STUBS, false), files, STUBS);
  assert.deepEqual(new Uint8Array(readFileSync(join(dir, "vendor/pfu.tgz"))), tgz);
  assert.equal(readManifestFiles(dir)["vendor/pfu.tgz"], sha(tgz));
  writeFileSync(join(dir, "vendor/pfu.tgz"), new Uint8Array([1, 2, 3]));
  assert.deepEqual(planRegen(dir, files, STUBS, false).refused, ["vendor/pfu.tgz"], "an edited tarball is refused like any file");
});

test("a second run of the same files changes nothing and refuses nothing", () => {
  const dir = generated();
  const before = snapshot(dir);
  const plan = planRegen(dir, OLD, STUBS, false);
  assert.deepEqual(plan.refused, []);
  assert.deepEqual(plan.delete, []);
  applyRegen(dir, plan, OLD, STUBS);
  assert.deepEqual(snapshot(dir), before);
});

test("empty input: no generated files and no manifest writes an empty manifest", () => {
  const dir = join(scratch(), "app");
  const plan = planRegen(dir, new Map(), new Map(), false);
  assert.deepEqual(plan, { write: [], delete: [], refused: [], kept: [], refusals: [], stubs: [], notes: [], seen: {} });
  applyRegen(dir, plan, new Map(), new Map());
  assert.equal(read(dir, MANIFEST_FILE), `{\n  "generator": "seeded-codegen",\n  "files": {}\n}\n`);
});

// ── Python custom files: *_custom.py ────────────────────────────────────────────────────────────────────

const PY_STUB = "server/note_custom.py";
const PY_STUB_TEXT = '"""Stub."""\n';
const PY_OLD = new Map<string, string>([
  ["package.json", '{"name":"notes"}\n'],
  ["server/app.py", "# app v1\n"],
  ["server/routers/note.py", "# router v1\n"],
  ["server/routers/tag.py", "# tag router\n"],
]);
const PY_NEXT = new Map<string, string>([
  ["package.json", '{"name":"notes"}\n'],
  ["server/app.py", "# app v2\n"],
  ["server/routers/note.py", "# router v2\n"],
]);
const PY_STUBS = new Map([[PY_STUB, PY_STUB_TEXT]]);

/** A folder as a successful generation of PY_OLD left it: files, stub and manifest. */
function generatedPython(): string {
  const dir = join(scratch(), "app");
  const plan = planRegen(dir, PY_OLD, PY_STUBS, false);
  assert.deepEqual(plan.refused, []);
  assert.deepEqual(plan.stubs, [PY_STUB], "the stub is written when absent");
  applyRegen(dir, plan, PY_OLD, PY_STUBS);
  assert.equal(read(dir, PY_STUB), PY_STUB_TEXT);
  return dir;
}

test("a *_custom.py stub is written only when absent, never again, and never listed in the manifest", () => {
  const dir = generatedPython();
  assert.ok(!(PY_STUB in readManifestFiles(dir)));
  writeFileSync(join(dir, PY_STUB), "# my rules\n");
  for (const force of [false, true]) {
    const plan = planRegen(dir, PY_NEXT, new Map([[PY_STUB, '"""A new stub."""\n']]), force);
    assert.deepEqual(plan.refused, []);
    assert.deepEqual(plan.stubs, [], force ? "not with --force either" : "the file exists");
    applyRegen(dir, plan, PY_NEXT, PY_STUBS);
    assert.equal(read(dir, PY_STUB), "# my rules\n");
  }
});

test("a *_custom.py at any depth is the person's: never written, deleted or refused, even when the render names it", () => {
  const dir = generatedPython();
  put(dir, { "server/models/deeper_custom.py": "# mine\n" });
  const files = new Map([...PY_NEXT, ["server/models/deeper_custom.py", "# generated?\n"], [PY_STUB, "# generated?\n"]]);
  const plan = planRegen(dir, files, PY_STUBS, true);
  for (const p of ["server/models/deeper_custom.py", PY_STUB]) assert.ok(![...plan.write, ...plan.delete, ...plan.refused].includes(p), p);
  applyRegen(dir, plan, files, PY_STUBS);
  assert.equal(read(dir, "server/models/deeper_custom.py"), "# mine\n");
  assert.equal(read(dir, PY_STUB), PY_STUB_TEXT);
  assert.ok(!("server/models/deeper_custom.py" in readManifestFiles(dir)));
});

test("a server/*_custom.py no resource declares hooks or actions for any more is left as it is and noted", () => {
  const dir = generatedPython();
  put(dir, { "server/models/deeper_custom.py": "# mine\n" });
  const plan = planRegen(dir, PY_NEXT, new Map(), false);
  assert.deepEqual(plan.notes, [PY_STUB], "only server/*_custom.py, as only src/server/*.custom.ts for TypeScript");
  applyRegen(dir, plan, PY_NEXT, new Map());
  assert.equal(read(dir, PY_STUB), PY_STUB_TEXT);
  assert.deepEqual(planRegen(dir, PY_NEXT, PY_STUBS, false).notes, [], "no note while the resource still declares them");
});

test("both stacks' custom files are scanned for notes, sorted", () => {
  const dir = generatedPython();
  put(dir, { [STUB]: STUB_TEXT, "server/other_custom.py": "# mine\n", "server/not-custom.py.txt": "x\n" });
  assert.deepEqual(planRegen(dir, PY_NEXT, PY_STUBS, false).notes, ["server/other_custom.py", STUB]);
});

test("a TypeScript app regenerated as a Python app (and back): the listed, unedited files of the other stack go; custom files stay", () => {
  const dir = generated();
  const tsCustom = read(dir, STUB);
  const toPython = planRegen(dir, PY_OLD, PY_STUBS, false);
  assert.deepEqual(toPython.refused, []);
  assert.deepEqual([...toPython.delete].sort(), ["src/server/note-router.ts", "src/server/tag-router.ts", "src/shared/note.ts", "src/shared/tag.ts"]);
  assert.deepEqual(toPython.notes, [STUB], "the TypeScript custom file is noted, not deleted");
  applyRegen(dir, toPython, PY_OLD, PY_STUBS);
  assert.equal(read(dir, STUB), tsCustom);
  assert.equal(read(dir, PY_STUB), PY_STUB_TEXT);
  for (const p of PY_OLD.keys()) assert.equal(read(dir, p), PY_OLD.get(p));

  const back = planRegen(dir, OLD, STUBS, false);
  assert.deepEqual(back.refused, []);
  assert.deepEqual([...back.delete].sort(), ["server/app.py", "server/routers/note.py", "server/routers/tag.py"]);
  assert.deepEqual(back.notes, [PY_STUB]);
  applyRegen(dir, back, OLD, STUBS);
  assert.equal(read(dir, PY_STUB), PY_STUB_TEXT, "the Python custom file stays");
  assert.equal(read(dir, STUB), tsCustom);
});

test("an edited file of the other stack is refused on a switch, as any edited stale file", () => {
  const dir = generated();
  append(dir, "src/shared/tag.ts", "// mine\n");
  const plan = planRegen(dir, PY_OLD, PY_STUBS, false);
  assert.deepEqual(plan.refused, ["src/shared/tag.ts"]);
});
