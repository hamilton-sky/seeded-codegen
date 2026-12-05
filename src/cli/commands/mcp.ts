import type { Command } from "../io";

export const command: Command = {
  name: "mcp",
  summary: "serve the tools over MCP on stdio (for Claude Code and other MCP clients)",
  usage: ["usage: mcp"],
  async run(argv, io) {
    if (argv.length) {
      io.err("usage: mcp");
      return 1;
    }
    // loaded here so every other command starts without the SDK
    const { serve } = await import("../../mcp/server");
    await serve();
    // serve() resolves when the transport closes
    return 0;
  },
};
