// The MCP SDK and zod, loaded with `require` and typed here at the boundary. Their .d.cts declarations only compile
// under `esModuleInterop` (or `skipLibCheck`), which this repo's tsconfig sets neither of; typing the few calls the server
// makes keeps the rest of src/mcp/ checked, and the SDK's version pinned in package.json decides what they mean.

export type Text = { type: "text"; text: string };
export type ToolResult = { content: Text[]; structuredContent?: Record<string, unknown>; isError?: boolean };
export type Extra = {
  signal?: AbortSignal;
  _meta?: { progressToken?: string | number };
  sendNotification: (n: { method: string; params: Record<string, unknown> }) => Promise<void>;
};
export type ToolAnnotations = { title?: string; readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean };
export type ToolConfig = { title: string; description: string; inputSchema: Record<string, unknown>; annotations: ToolAnnotations };
export type ResourceContents = { contents: { uri: string; mimeType: string; text: string }[] };
export type PromptResult = { description?: string; messages: { role: "user" | "assistant"; content: Text }[] };

export interface McpServerLike {
  registerTool(name: string, config: ToolConfig, cb: (args: Record<string, unknown>, extra: Extra) => Promise<ToolResult>): unknown;
  registerResource(name: string, uri: string, config: { title?: string; description?: string; mimeType?: string }, cb: (uri: URL) => Promise<ResourceContents>): unknown;
  registerResource(
    name: string,
    template: unknown,
    config: { title?: string; description?: string; mimeType?: string },
    cb: (uri: URL, vars: Record<string, string | string[]>) => Promise<ResourceContents>,
  ): unknown;
  registerPrompt(name: string, config: { title?: string; description?: string; argsSchema?: Record<string, unknown> }, cb: (args: Record<string, string | undefined>) => PromptResult | Promise<PromptResult>): unknown;
  connect(transport: unknown): Promise<void>;
  close(): Promise<void>;
  server: {
    getClientCapabilities(): { roots?: object } | undefined;
    listRoots(): Promise<{ roots: { uri: string; name?: string }[] }>;
    onclose?: () => void;
  };
}

type McpModule = { McpServer: new (info: { name: string; version: string; title?: string }, options?: { instructions?: string }) => McpServerLike; ResourceTemplate: new (uri: string, cb: { list: (() => Promise<{ resources: { uri: string; name: string; title?: string; description?: string; mimeType?: string }[] }>) | undefined; complete?: Record<string, (v: string) => string[]> }) => unknown };

export const { McpServer, ResourceTemplate } = require("@modelcontextprotocol/sdk/server/mcp.js") as McpModule;
export const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js") as { StdioServerTransport: new () => unknown };

// zod's schemas are built with the same few calls; `any` is confined to this one binding.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const z: any = require("zod").z ?? require("zod");
