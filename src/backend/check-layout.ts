// CLI: node dist/backend/check-layout.js <appDir>
// Exit 0 and an `ok:` line when every file in the app is generated and unedited, custom, kept or tool output;
// otherwise one `- ` line per problem and exit 5. Exit 1 on usage. See layout.ts for the rules.
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { checkLayout, describe } from "./layout";

const argv = process.argv.slice(2);
if (argv.length !== 1) {
  console.error("usage: check-layout <appDir>");
  process.exit(1);
}
const appDir = resolve(argv[0]!);
if (!existsSync(appDir) || !statSync(appDir).isDirectory()) {
  console.log(`- ${appDir} is not a folder.`);
  process.exit(5);
}
const problems = checkLayout(appDir);
if (problems.length) {
  console.log(problems.map((p) => describe(p)).join("\n"));
  process.exit(5);
}
console.log(`ok: layout clean -> ${appDir}`);
