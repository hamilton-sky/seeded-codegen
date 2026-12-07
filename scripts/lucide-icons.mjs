#!/usr/bin/env node
// Writes web-ui/lucide-icons.json: the version of lucide-react the generated apps pin and every icon name it has (the
// files under dist/esm/icons/, aliases included), which the spec's `icon` keys are checked against.
//
//   node scripts/lucide-icons.mjs <path to an installed lucide-react>
//
// Run it again, with the new version installed, whenever LUCIDE_VERSION in src/web/kits.ts changes;
// src/http/icons.test.ts fails until the two agree.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node scripts/lucide-icons.mjs <node_modules/lucide-react>");
  process.exit(1);
}
const { version } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
const names = readdirSync(join(dir, "dist", "esm", "icons"))
  .filter((f) => f.endsWith(".mjs"))
  .map((f) => f.slice(0, -4))
  .sort();
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "web-ui", "lucide-icons.json");
writeFileSync(out, `${JSON.stringify({ package: "lucide-react", version, license: "ISC", names })}\n`);
console.log(`wrote ${names.length} names of lucide-react ${version} to ${out}`);
