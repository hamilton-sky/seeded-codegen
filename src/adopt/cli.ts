#!/usr/bin/env node
// Temporary entry for adopt (the Phase 3 `codegen adopt` wraps adoptDb / adoptOpenApi):
//   node dist/adopt/cli.js --db <postgres-url | file.sqlite> [--schema public] --out spec.json [--strict]
//   node dist/adopt/cli.js --openapi <file.json|.yaml> --out spec.json [--strict]
// Writes spec.json, spec.extended.json (only when keys were held back) and adopt-report.md next to it.
// Exit 0: written. Exit 1: usage. Exit 2: refused (the source cannot be read, nothing adoptable, the spec does not
// validate, or --strict and something was refused), with "- " lines on stdout like `build`.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { adoptDb } from "./db";
import { adoptOpenApi } from "./openapi";
import type { AdoptResult } from "./types";

const USAGE = "usage: adopt (--db <postgres-url|file.sqlite> [--schema <name>] | --openapi <file>) --out <spec.json> [--strict]";

export async function main(argv: string[]): Promise<number> {
  let db: string | undefined;
  let openapi: string | undefined;
  let out: string | undefined;
  let schema: string | undefined;
  let strict = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string | undefined => argv[++i];
    if (a === "--db" && db === undefined) db = next();
    else if (a === "--openapi" && openapi === undefined) openapi = next();
    else if (a === "--out" && out === undefined) out = next();
    else if (a === "--schema" && schema === undefined) schema = next();
    else if (a === "--strict" && !strict) strict = true;
    else {
      process.stderr.write(`${USAGE}\n`);
      return 1;
    }
  }
  if (!out || (db === undefined) === (openapi === undefined) || [db, openapi, out].some((v) => v === "") || (schema !== undefined && db === undefined)) {
    process.stderr.write(`${USAGE}\n`);
    return 1;
  }
  let result: AdoptResult;
  try {
    result = db !== undefined ? await adoptDb(db, { schema }) : await adoptOpenApi(openapi!);
  } catch (e) {
    process.stdout.write(`- ${e instanceof Error ? e.message.replace(/\s*\n\s*/g, " ") : String(e)}\n`);
    return 2;
  }
  const dir = dirname(out);
  mkdirSync(dir, { recursive: true });
  const reportPath = join(dir, "adopt-report.md");
  writeFileSync(reportPath, result.reportMd);
  const refused = result.report.filter((r) => r.level === "refused");
  if (result.errors.length || (strict && refused.length)) {
    process.stdout.write([...result.errors, ...(strict ? refused.map((r) => `${r.where}: ${r.message}`) : [])].map((m) => `- ${m}`).join("\n") + `\nThe report is in ${reportPath}.\n`);
    return 2;
  }
  writeFileSync(out, `${JSON.stringify(result.spec, null, 2)}\n`);
  const held = result.report.filter((r) => r.level === "pending").length;
  if (held) writeFileSync(out.replace(/\.json$/, "") + ".extended.json", `${JSON.stringify(result.extended, null, 2)}\n`);
  const n = (l: string): number => result.report.filter((r) => r.level === l).length;
  process.stdout.write(`Adopted ${result.spec.resources.length} resource(s) into ${out}; report: ${reportPath}\nrefused ${n("refused")}, not adopted ${n("unmapped")}, to confirm ${n("guess")}, held back ${held}\n`);
  return 0;
}

if (require.main === module) main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { process.stderr.write(`${e instanceof Error ? e.stack : e}\n`); process.exit(1); });
