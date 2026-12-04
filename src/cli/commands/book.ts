import { book, chapterList, findTopic, houseSpecSchema } from "../../agent-api";
import { type Command, parse, usageFail } from "../io";

const usage = ["usage: book [chapter] [--json]"];

export const command: Command = {
  name: "book",
  summary: "read the book: the root page, a chapter, a key, an error code or a recipe",
  usage,
  async run(argv, io) {
    const p = parse(argv, {}, usage, io);
    if (typeof p === "number") return p;
    const id = p.positionals.join(" ") || undefined;
    if (p.values.json === true) io.out(JSON.stringify({ id: id ?? null, text: book(id), chapters: id ? undefined : chapterList().map((c) => ({ id: c.id, title: c.title, read_when: c.read_when })) }, null, 2));
    else io.out(book(id));
    return 0;
  },
};

const topicUsage = ["usage: topic <words...> [--json]"];

export const topic: Command = {
  name: "topic",
  summary: "which chapter or key says a rule: topic only a manager can approve",
  usage: topicUsage,
  async run(argv, io) {
    const p = parse(argv, {}, topicUsage, io);
    if (typeof p === "number") return p;
    if (!p.positionals.length) return usageFail(io, topicUsage);
    const hits = findTopic(p.positionals.join(" "));
    if (p.values.json === true) io.out(JSON.stringify(hits, null, 2));
    else io.out(hits.length ? hits.map((h) => `${h.id}\t${h.title}${h.why ? `\t${h.why}` : ""}`).join("\n") : "nothing matches; if no key says the rule, it is a hook: book hooks");
    return 0;
  },
};

const schemaUsage = ["usage: schema"];

export const schema: Command = {
  name: "schema",
  summary: "the house spec's JSON Schema",
  usage: schemaUsage,
  async run(argv, io) {
    const p = parse(argv, {}, schemaUsage, io);
    if (typeof p === "number") return p;
    io.out(JSON.stringify(houseSpecSchema(), null, 2));
    return 0;
  },
};
