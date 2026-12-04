#!/usr/bin/env node
// Temporary entry point for the book (the Phase 3 `codegen` CLI wraps it):
//   node dist/book/cli.js book [id]
//   node dist/book/cli.js topic <words...>
//   node dist/book/cli.js check <spec.json> [--request <file>] [--backend <id>] [--stepper-dir <dir>] [--json] [--strict]
// check exits 0 when the spec has no errors, 2 when it has, and 6 with --strict when it only has warnings.
import { readFileSync } from "node:fs";
import { book, checkSpec, findTopic, issueLine } from "./index";

export async function main(argv: string[], out: (s: string) => void = (s) => process.stdout.write(`${s}\n`), err: (s: string) => void = (s) => process.stderr.write(`${s}\n`)): Promise<number> {
  const [cmd, ...rest] = argv;
  if (cmd === "book") {
    out(book(rest.join(" ") || undefined));
    return 0;
  }
  if (cmd === "topic") {
    if (!rest.length) {
      err("usage: topic <words...>");
      return 1;
    }
    const hits = findTopic(rest.join(" "));
    out(hits.length ? hits.map((h) => `${h.id}\t${h.title}${h.why ? `\t${h.why}` : ""}`).join("\n") : "nothing matches; if no key says the rule, it is a hook: book hooks");
    return 0;
  }
  if (cmd === "check") {
    const flags = new Set(["--json", "--strict"]);
    const valued = new Set(["--request", "--backend", "--stepper-dir"]);
    const files: string[] = [];
    const opts: Record<string, string> = {};
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i]!;
      if (valued.has(a) && i + 1 < rest.length) opts[a] = rest[++i]!;
      else if (!flags.has(a) && !a.startsWith("--")) files.push(a);
      else if (!flags.has(a)) {
        err(`unknown option ${a}`);
        return 1;
      }
    }
    if (files.length !== 1) {
      err("usage: check <spec.json> [--request <file>] [--backend <id>] [--stepper-dir <dir>] [--json] [--strict]");
      return 1;
    }
    let spec: unknown;
    try {
      spec = JSON.parse(readFileSync(files[0]!, "utf8"));
    } catch (e) {
      const issue = { code: "spec_not_json", severity: "error" as const, path: "", message: `The spec is not valid JSON: ${(e as Error).message}`, fix: "return one JSON object, nothing around it", see: "start-here" };
      if (rest.includes("--json")) out(JSON.stringify({ ok: false, errors: [issue], warnings: [], info: [] }, null, 2));
      else out(issueLine({ ...issue, severity: "error" }));
      return 2;
    }
    let request: string | undefined;
    if (opts["--request"]) {
      try {
        request = readFileSync(opts["--request"], "utf8");
      } catch (e) {
        err(`cannot read the request file: ${(e as Error).message}`);
        return 1;
      }
    }
    const result = await checkSpec(spec, { request, backend: opts["--backend"], stepperDir: opts["--stepper-dir"] });
    if (rest.includes("--json")) out(JSON.stringify(result, null, 2));
    else {
      const all = [...result.errors, ...result.warnings, ...result.info];
      out(all.length ? all.map(issueLine).join("\n") : "ok: no errors, no warnings");
      if (all.length) out(`${result.errors.length} error(s), ${result.warnings.length} warning(s), ${result.info.length} note(s)`);
    }
    return result.errors.length ? 2 : result.warnings.length && rest.includes("--strict") ? 6 : 0;
  }
  err("usage: node dist/book/cli.js book [id] | topic <words...> | check <spec.json> [--request f] [--backend id] [--json] [--strict]");
  return 1;
}

if (require.main === module) main(process.argv.slice(2)).then((code) => process.exit(code));
