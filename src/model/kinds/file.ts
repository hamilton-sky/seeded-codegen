// The file kind: a field that holds the id of an upload (POST /files answers the id; the row names it). Stored as text.
// The `image` kind (image.ts) is the same with pictures only (its default `accept`) and a thumbnail in the UI.
//
// What zod and the Pydantic check functions can say about one value is its shape: a string, not blank. Whether the
// id names an upload, of a type and a size the field takes, is the router's (checkFiles in src/server/files.ts) or the
// Python check function's (server/files.py): the store is on disk, not in the schema, which the UI imports too.
import { str } from "../../shared/literals";
import { acceptOf, fileId, fileTooBig, fileUnknown, fileWrongType, maxBytesOf, sampleTypeOf, SAMPLE_FILE_ID } from "../files";
import { type FieldKind, type KindId, msg, type PyStep, type Rejection, type SqlLimit, zodError } from "../kind-support";
import type { ModelField } from "../api-model";

/** The steps every file field's Python check function has: shape, blank, then the upload's existence, type and size. */
function fileSteps(f: ModelField): PyStep[] {
  const steps: PyStep[] = [{ when: "not isinstance(value, str)", message: fileId(f) }];
  if (f.required) steps.push({ when: "rules.js_blank(value)", message: msg.required(f) });
  steps.push(
    { when: "files.describe(value) is None", message: fileUnknown(f) },
    { when: `not files.accepts(${JSON.stringify(acceptOf(f))}, value)`, message: fileWrongType(f) },
    { when: `files.too_big(${maxBytesOf(f)}, value)`, message: fileTooBig(f) },
  );
  return steps;
}

const rejections = (f: ModelField): Rejection[] => [
  ...(f.required ? [{ family: "blank" as const, title: `a blank ${f.name} is 400`, values: ["   "] }] : []),
  { family: "values", title: `${f.name} naming a file nobody uploaded is 400`, values: [SAMPLE_FILE_ID] },
];

export function makeFileKind(id: KindId & ("file" | "image")): FieldKind {
  return {
    id,
    zod: (f) =>
      `z.string({ error: (iss) => (iss.input === undefined ? ${str(msg.required(f))} : ${str(fileId(f))}) })` +
      `.refine((v) => !v.includes("\\u0000"), ${zodError(msg.nul(f))})` +
      (f.required ? `.refine((v) => v.trim() !== "", ${zodError(msg.required(f))})` : ""),
    types: { drizzle: "text", sqlalchemy: "Text", python: "str" },
    limits: (): SqlLimit[] => [],
    python: (f) => ({ returns: "str", doc: `${f.name}: the id of an upload, the TypeScript app's rules, first failing first.`, steps: fileSteps(f), ret: "value" }),
    control: () => id,
    sampleTs: (f) => `await sampleFile(${str(sampleTypeOf(f))})`,
    samplePy: (f) => `sample_file(client, ${str(sampleTypeOf(f))})`,
    sampleValue: () => SAMPLE_FILE_ID,
    rejections,
  };
}

export const fileKind: FieldKind = makeFileKind("file");
