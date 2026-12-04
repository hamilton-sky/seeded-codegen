// The tags kind: a list of strings. With `values` a multi-select from that list; without, free tags (trimmed, lowercased,
// 1 to 40 characters). Duplicates collapse silently, order is kept; `minItems` and `maxItems` (default 20) count the
// result. Postgres text[] with a GIN index; SQLite JSON text.
import type { ModelField } from "../api-model";
import { TAGS_DEFAULT_MAX } from "../formats";
import { type FieldKind, msg, type Normalization, type Rejection, typedZod, zodError } from "../kind-support";
import { str } from "../../shared/literals";

const bounds = (f: ModelField): { min: number; max: number } => ({ min: f.minItems ?? 0, max: f.maxItems ?? TAGS_DEFAULT_MAX });

/** The rules object the zod schema and the Python check both read: the values, the counts and the messages. */
function rules(f: ModelField): { values?: string[]; min: number; max: number; messages: Record<"notOne" | "length" | "min" | "max", string> } {
  const { min, max } = bounds(f);
  return {
    ...(f.values ? { values: f.values } : {}),
    min,
    max,
    messages: { notOne: msg.tagNotOne(f, f.values ?? []), length: msg.tagLength(f), min: msg.minItems(f, min), max: msg.maxItems(f, max) },
  };
}

/** `n` distinct tags a test may send: the field's own values, else `tag-1`, `tag-2`... */
function tags(f: ModelField, n: number): string[] {
  return f.values ? f.values.slice(0, n) : Array.from({ length: n }, (_, i) => `tag-${i + 1}`);
}

/** How many tags a sample holds: two, kept inside the counts (and the values there are). */
function sampleCount(f: ModelField): number {
  const { min, max } = bounds(f);
  return Math.min(Math.max(2, min), max, f.values?.length ?? max);
}

export const tagsKind: FieldKind = {
  id: "tags",
  runtime: true,
  zodImports: ["tagsProblem", "normalizeTags"],
  zod: (f) =>
    `z.array(z.string({ error: ${str(msg.wrongType(f))} }), { error: (iss) => (iss.input === undefined ? ${str(msg.required(f))} : ${str(msg.wrongType(f))}) })` +
    `.superRefine((v, ctx) => {\n  const problem = tagsProblem(v, ${JSON.stringify(rules(f))});\n  if (problem !== undefined) ctx.addIssue({ code: "custom", message: problem });\n})` +
    `.transform((v) => normalizeTags(v, ${JSON.stringify({ ...(f.values ? { values: f.values } : {}) })}))`,
  types: { drizzle: "text", sqlalchemy: "JSON", python: "list[str]" },
  drizzleColumn: { from: "pg-core", builder: (_f, column) => `text(${JSON.stringify(column)}).array()` },
  sqlalchemyType: () => "_sa.JSON(none_as_null=True)",
  limits: () => [],
  python: (f) => {
    const r = rules(f);
    return {
      returns: "list[str]",
      doc: `${f.name}: the TypeScript app's rules, first failing first.`,
      steps: [
        { when: "not isinstance(value, list) or not all(isinstance(tag, str) for tag in value)", message: msg.wrongType(f) },
        {
          when: `(problem := kinds.tags_problem(value, ${r.values ? JSON.stringify(r.values) : "None"}, ${r.min}, ${r.max}, ${JSON.stringify(r.messages)})) is not None`,
          message: "",
          messageExpr: "problem",
        },
      ],
      ret: `kinds.normalize_tags(value, ${r.values ? "False" : "True"})`,
    };
  },
  control: () => "tags",
  sampleTs: (f) => JSON.stringify(tags(f, sampleCount(f))),
  samplePy: (f) => JSON.stringify(tags(f, sampleCount(f))),
  sampleValue: (f) => tags(f, sampleCount(f)),
  rejections: (f): Rejection[] => {
    const { min, max } = bounds(f);
    const out: Rejection[] = [
      { family: "format", title: `${f.name} that is not a list is 400`, values: ["tag-1", { json: 7 }, { json: { tag: "tag-1" } }] },
      { family: "format", title: `${f.name} with a tag that is not text is 400`, values: [{ json: [1, 2] }, { json: [null] }] },
    ];
    if (f.values) out.push({ family: "values", title: `${f.name} with a tag outside its values is 400`, values: [{ json: ["not-one-of-them"] }] });
    else out.push({ family: "limits", title: `${f.name} rejects a blank tag and a tag over 40 characters`, values: [{ json: ["   "] }, { json: ["x".repeat(41)] }] });
    if (max < (f.values?.length ?? 51)) out.push({ family: "limits", title: `${f.name} rejects more than ${max} tags for maxItems`, values: [{ json: tags(f, max + 1) }] });
    if (min >= 1) out.push({ family: "limits", title: `${f.name} rejects fewer than ${min} tags for minItems`, values: [{ json: tags(f, min - 1) }] });
    return out;
  },
  normalizations: (f): Normalization[] =>
    f.values
      ? [{ title: `${f.name} collapses a repeated tag and keeps the order`, send: [f.values[0], f.values[0]], expect: [f.values[0]] }]
      : [{ title: `${f.name} trims, lowercases and collapses repeated tags`, send: [" Red ", "red", "BLUE"], expect: ["red", "blue"] }],
};
