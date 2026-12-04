#!/usr/bin/env node
// `seeded-codegen` (alias `scg`): every capability of src/agent-api.ts as a subcommand. Exit codes are the old entry
// points' (0 ok, 1 usage, 2 spec refused, 3 gate failed, 4 regeneration refused, 5 layout problems, 6 finish gate failed
// or lint warnings under --strict, 7 migration refused); --json prints one JSON object instead of the lines.
import { command as adopt } from "./commands/adopt";
import { command as build } from "./commands/build";
import { command as check } from "./commands/check";
import { command as edit } from "./commands/edit";
import { command as gate } from "./commands/gate";
import { command as init } from "./commands/init";
import { command as lint } from "./commands/lint";
import { command as mcp } from "./commands/mcp";
import { command as migrate } from "./commands/migrate";
import { command as book, schema, topic } from "./commands/book";
import { type Command, type Io, stdio } from "./io";

export const COMMANDS: readonly Command[] = [init, build, edit, check, book, topic, lint, schema, adopt, migrate, gate, mcp];

export function helpText(): string[] {
  const width = Math.max(...COMMANDS.map((c) => c.name.length));
  return ["usage: seeded-codegen <command> [options]   (alias: scg)", "", ...COMMANDS.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`), "", "Every command takes --json. Start with: seeded-codegen book start-here"];
}

export async function main(argv: string[], io: Io = stdio): Promise<number> {
  const [name, ...rest] = argv;
  if (name === undefined) {
    for (const l of helpText()) io.err(l);
    return 1;
  }
  if (name === "--help" || name === "-h" || name === "help") {
    const c = COMMANDS.find((x) => x.name === rest[0]);
    for (const l of c ? c.usage : helpText()) io.out(l);
    return 0;
  }
  if (name === "--version" || name === "-v") {
    io.out((require("../../package.json") as { version: string }).version);
    return 0;
  }
  const command = COMMANDS.find((c) => c.name === name);
  if (!command) {
    io.err(`unknown command ${JSON.stringify(name)}`);
    for (const l of helpText()) io.err(l);
    return 1;
  }
  if (rest.includes("--help") || rest.includes("-h")) {
    for (const l of command.usage) io.out(l);
    return 0;
  }
  try {
    return await command.run(rest, io);
  } catch (e) {
    // not a refusal but a bug or an unreadable folder: the error and its stack, exit 1, as the old entry points do
    io.err(e instanceof Error ? (e.stack ?? e.message) : String(e));
    return 1;
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => {
      // `mcp` keeps the process alive on stdio; every other command is done
      process.exitCode = code;
    },
    (e) => {
      console.error(e);
      process.exitCode = 1;
    },
  );
}
