// Smoke test of the MCP servers without a model: converts a reference spec into tool calls and checks the result.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url));
const spec = JSON.parse(readFileSync(process.argv[2], "utf8"));
const client = new Client({ name: "t", version: "1" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(HERE, "builder-mcp.mjs")], env: { ...process.env, BUILDER_RUN_DIR: process.argv[3] } }));
console.log((await client.listTools()).tools.map((t) => t.name).join(" "));
let errs = 0;
const call = async (name, args) => {
  const r = await client.callTool({ name, arguments: args });
  const t = r.content[0].text;
  if (r.isError) { errs++; console.log("ERR", name, t.slice(0, 600)); }
  return t;
};
if (spec.auth) await call("set_auth", spec.auth);
for (const r of spec.resources) {
  await call("add_resource", { name: r.name, path: r.path, operations: r.operations, filters: r.filters, fields: r.fields,
    refs: r.refs.map(({ resource, ...x }) => ({ parent: resource, ...x })), owner: r.owner, hooks: r.hooks, actions: r.actions });
}
for (const r of spec.resources) {
  if (r.stateMachine) await call("set_state_machine", { resource: r.name, field: r.stateMachine.field, editable: r.stateMachine.editable, transitions: r.stateMachine.transitions });
  if (r.computed) await call("add_computed", { resource: r.name, computed: r.computed });
  if (r.aggregates) await call("add_aggregates", { resource: r.name, aggregates: r.aggregates });
  if (r.permissions) await call("set_permissions", { resource: r.name, ...r.permissions });
}
if (spec.jobs) await call("add_jobs", { jobs: spec.jobs });
if (spec.webhooks) await call("add_webhooks", { webhooks: spec.webhooks });
console.log((await call("finish", {})).slice(0, 300));
console.log("errors:", errs);
await client.close();
