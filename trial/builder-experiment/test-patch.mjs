// Smoke test of the apply_json_patch toolset: the edit reference's changes as one patch, plus a failing patch.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const HERE = dirname(fileURLToPath(import.meta.url));
const client = new Client({ name: "t", version: "1" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(HERE, "builder-mcp.mjs")], env: { ...process.env, BUILDER_RUN_DIR: process.argv[2], BUILDER_TOOLSET: "patch", BUILDER_INITIAL: join(HERE, "../../examples/business/helpdesk.spec.json") } }));
const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); console.log(r.isError ? "ERR" : "ok ", r.content[0].text.slice(0, 500)); };
await call("apply_json_patch", { patch: [{ op: "add", path: "/resources/0/fields/-", value: { name: "breached", type: "boolean", default: false, readOnly: true } }, { op: "add", path: "/resources/7/x", value: 1 }] });
await call("apply_json_patch", { patch: [{ op: "add", path: "/resources/0/fields/-", value: { name: "breached", type: "boolean", default: false, readOnly: true } }] });
await call("finish", {});
await client.close();
