#!/usr/bin/env node
// Rebuilds panel-frame-ui-0.2.5-9a38c04.tgz from the pinned commit of a local panel-frame-ui clone.
//
//   node vendor/panel-frame-ui/pack.mjs           writes the tarball beside this script and prints its sha256
//   node vendor/panel-frame-ui/pack.mjs --check   rebuilds into a temp folder; prints "tarball matches <sha256>"
//                                                 when it equals the committed tarball and the pin in
//                                                 src/web/vendor.ts, else exits 1
//
// PFU_DIR names the clone (default /home/claude/hamilton-sky-panel-frame-ui). The clone is only read: `git archive` exports the
// commit into a temp folder, which builds with the clone's node_modules through a symlink (nothing is installed
// into the clone), then `npm pack --ignore-scripts` (the package's prepack needs pnpm) packs it.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const COMMIT = "9a38c04";
const NAME = `panel-frame-ui-0.2.5-${COMMIT}.tgz`;
const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const pfuDir = process.env.PFU_DIR ?? "/home/claude/hamilton-sky-panel-frame-ui";
const args = process.argv.slice(2);
const check = args[0] === "--check";
if (args.length > 1 || (args.length === 1 && !check)) {
  console.error("usage: node vendor/panel-frame-ui/pack.mjs [--check]");
  process.exit(1);
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function sh(command, commandArgs, cwd) {
  const r = spawnSync(command, commandArgs, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) {
    console.error(`${command} ${commandArgs.join(" ")} failed in ${cwd}:\n${r.error ? r.error.message : ""}${r.stdout ?? ""}${r.stderr ?? ""}`);
    process.exit(1);
  }
  return r.stdout;
}

if (!existsSync(join(pfuDir, "node_modules"))) {
  console.error(`${pfuDir}/node_modules is missing: set PFU_DIR to a panel-frame-ui clone with its dependencies installed`);
  process.exit(1);
}

const temp = mkdtempSync(join(tmpdir(), "pfu-pack-"));
let tarball;
try {
  const src = join(temp, "src");
  const out = join(temp, "out");
  mkdirSync(src);
  mkdirSync(out);
  sh("git", ["-C", pfuDir, "archive", "--format=tar", "-o", join(temp, "src.tar"), COMMIT], temp);
  sh("tar", ["-xf", join(temp, "src.tar"), "-C", src], temp);
  symlinkSync(join(pfuDir, "node_modules"), join(src, "node_modules"), "dir");
  sh("npm", ["run", "build"], src);
  unlinkSync(join(src, "node_modules"));
  const packed = JSON.parse(sh("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", out], src));
  tarball = readFileSync(join(out, packed[0].filename));
} finally {
  rmSync(temp, { recursive: true, force: true });
}

const built = sha256(tarball);
const target = join(here, NAME);
if (!check) {
  writeFileSync(target, tarball);
  console.log(`wrote ${NAME} (${tarball.length} bytes) sha256 ${built}`);
  process.exit(0);
}

const committed = existsSync(target) ? sha256(readFileSync(target)) : "(missing)";
const pin = /PFU_SHA256 = "([0-9a-f]{64})"/.exec(readFileSync(join(repo, "src", "web", "vendor.ts"), "utf8"))?.[1] ?? "(missing)";
if (built === committed && built === pin) {
  console.log(`tarball matches ${built}`);
} else {
  console.error(`tarball differs: rebuilt ${built}, committed ${committed}, pinned in src/web/vendor.ts ${pin}`);
  process.exit(1);
}
