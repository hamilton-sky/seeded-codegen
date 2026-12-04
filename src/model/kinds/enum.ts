// The enum kind: a string that takes only one of `values`.
import { str } from "../../shared/literals";
import { article, outside, type FieldKind, type Rejection, zodError } from "../kind-support";
import { blankRejection, stringDoc, stringKind, stringSteps, stringZod } from "./string";

const outsideValues = (f: { name: string; values?: string[] }): Rejection => ({
  family: "values",
  title: `${article(f.name)} ${f.name} outside its values is 400`,
  values: [outside(f.values!)],
});

export const enumKind: FieldKind = {
  ...stringKind,
  id: "enum",
  zod: (f) => `${stringZod(f)}.refine((v) => [${f.values!.map(str).join(", ")}].includes(v), ${zodError(`${f.name} must be one of ${f.values!.join(", ")}`)})`,
  python: (f) => ({
    returns: "str",
    doc: stringDoc(f),
    steps: [
      ...stringSteps(f),
      { when: `value not in (${f.values!.map(str).join(", ")}${f.values!.length === 1 ? "," : ""})`, message: `${f.name} must be one of ${f.values!.join(", ")}` },
    ],
    ret: "value",
  }),
  control: () => "select",
  // A `values` field takes its default, else its first value; a unique one cycles through them.
  sampleTs: (f) => (f.unique ? `[${f.values!.map(str).join(", ")}][n % ${f.values!.length}]` : str(typeof f.default === "string" ? f.default : f.values![0]!)),
  samplePy: (f) => (f.unique ? `[${f.values!.map(str).join(", ")}][n % ${f.values!.length}]` : str(typeof f.default === "string" ? f.default : f.values![0]!)),
  sampleValue: (f) => (typeof f.default === "string" ? f.default : f.values![0]!),
  rejections: (f) => [...blankRejection(f), outsideValues(f)],
};
