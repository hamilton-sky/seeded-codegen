// What every command shares: where output goes, how an Outcome is printed, how arguments are parsed.
import { parseArgs, type ParseArgsConfig } from "node:util";
import type { Outcome } from "../agent-api";

/** Where a command writes. Lines, without the trailing newline. */
export type Io = { out: (s: string) => void; err: (s: string) => void };

export const stdio: Io = { out: (s) => process.stdout.write(`${s}\n`), err: (s) => process.stderr.write(`${s}\n`) };

/** A command: its arguments after the subcommand name, and the exit code it ends with. */
export type Command = { name: string; summary: string; usage: string[]; run: (argv: string[], io: Io) => Promise<number> };

/** Prints an Outcome: as the old entry points print it, or with --json as one object. Returns its exit code. */
export function emit(io: Io, outcome: Outcome, json: boolean): number {
  if (json) {
    io.out(JSON.stringify({ ok: outcome.ok, exit: outcome.exit, stdout: outcome.stdout, stderr: outcome.stderr, data: outcome.data, ...(outcome.notYet ? { notYet: outcome.notYet } : {}) }, null, 2));
  } else {
    for (const l of outcome.stdout) io.out(l);
    for (const l of outcome.stderr) io.err(l);
  }
  return outcome.exit;
}

export type Parsed = { values: Record<string, string | boolean | undefined>; positionals: string[] };

/** parseArgs with every option declared, or the usage on stderr (exit 1). `--json` is always accepted. */
export function parse(argv: string[], options: NonNullable<ParseArgsConfig["options"]>, usage: string[], io: Io): Parsed | number {
  try {
    const { values, positionals } = parseArgs({ args: argv, options: { json: { type: "boolean" }, ...options }, allowPositionals: true, strict: true });
    return { values: values as Parsed["values"], positionals };
  } catch (e) {
    io.err(`error: ${(e as Error).message}`);
    for (const u of usage) io.err(u);
    return 1;
  }
}

export const usageFail = (io: Io, usage: string[]): number => {
  for (const u of usage) io.err(u);
  return 1;
};
