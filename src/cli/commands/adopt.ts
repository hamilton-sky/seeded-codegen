import { adoptDb, adoptOpenApi } from "../../agent-api";
import { type Command, emit, parse, usageFail } from "../io";

const usage = ["usage: adopt (--db <postgres-url|file.sqlite> [--schema <name>] | --openapi <file>) [--out spec.json] [--strict] [--json]"];

export const command: Command = {
  name: "adopt",
  summary: "derive a spec from a database or an OpenAPI document; writes spec.json and adopt-report.md",
  usage,
  async run(argv, io) {
    const p = parse(argv, { db: { type: "string" }, openapi: { type: "string" }, schema: { type: "string" }, out: { type: "string" }, strict: { type: "boolean" } }, usage, io);
    if (typeof p === "number") return p;
    const { db, openapi, schema } = p.values as Record<string, string | undefined>;
    if (p.positionals.length || (db === undefined) === (openapi === undefined) || (schema !== undefined && db === undefined)) return usageFail(io, usage);
    const o = { out: (p.values.out as string | undefined) ?? "spec.json", strict: p.values.strict === true };
    const outcome = db !== undefined ? await adoptDb(db, { ...o, schema }) : await adoptOpenApi(openapi!, o);
    // the result carries the whole spec; --json shows it, the text form shows the summary lines
    return emit(io, outcome, p.values.json === true);
  },
};
