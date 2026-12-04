// MCP smoke test for an installed package: node scripts/mcp-smoke.mjs <path to dist/cli/index.js>
// Starts `mcp` over stdio with the SDK's Client (resolved from the current folder's node_modules), lists the tools,
// calls book and validate_spec on a bad spec, and checks a path outside the working directory is refused.
import { createRequire } from "node:module";
import { resolve } from "node:path";

const cli = resolve(process.argv[2] ?? "node_modules/seeded-codegen/dist/cli/index.js");
const require = createRequire(`${process.cwd()}/`);
const sdk = createRequire(require.resolve("seeded-codegen/package.json"));
const { Client } = sdk("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = sdk("@modelcontextprotocol/sdk/client/stdio.js");

const fail = (m) => {
  console.error(`mcp smoke FAILED: ${m}`);
  process.exit(1);
};
const text = (r) => r.content.map((c) => c.text).join("\n");

const client = new Client({ name: "smoke", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli, "mcp"], cwd: process.cwd(), stderr: "inherit" }));
const names = (await client.listTools()).tools.map((t) => t.name);
for (const n of ["book", "find_topic", "lint_spec", "validate_spec", "build_app", "patch_spec", "check_app", "adopt_db", "adopt_openapi", "migrate_plan", "migrate_apply", "gate"]) if (!names.includes(n)) fail(`tool ${n} is missing (${names.join(", ")})`);
if (!/five rules/i.test(text(await client.callTool({ name: "book", arguments: { chapter: "start-here" } })))) fail("book start-here");
const bad = await client.callTool({ name: "validate_spec", arguments: { spec: { resources: [{ name: "x" }] } } });
if (!text(bad).split("\n").every((l) => l.startsWith("- ")) || bad.structuredContent?.exit !== 2) fail(`validate_spec: ${text(bad)}`);
const out = await client.callTool({ name: "validate_spec", arguments: { spec_path: "/etc/passwd" } });
if (!out.isError || !/outside the allowed folders/.test(text(out))) fail(`a path outside the roots was not refused: ${text(out)}`);
// the migration tools are the real thing: a folder with no applied spec says so (exit 1), it does not say "not yet"
const plan = await client.callTool({ name: "migrate_plan", arguments: { app_dir: ".", spec: { resources: [] } } });
if (plan.structuredContent?.exit !== 1 || !/applied-spec\.json is missing/.test(text(plan))) fail(`migrate_plan: ${text(plan)}`);
if ((await client.listResources()).resources.every((r) => r.uri !== "codegen://schema/house-spec")) fail("house-spec resource");
await client.close();
console.log(`mcp smoke ok: ${names.length} tools`);
