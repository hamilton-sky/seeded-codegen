// The text kind: long text. A string with a default maxLength of 10,000, kept with its line breaks; a textarea in forms,
// one clamped line in a list, `white-space: pre-wrap` in the detail.
import type { ModelField } from "../api-model";
import { type FieldKind, type Normalization } from "../kind-support";
import { blankRejection, lengthLimits, lengthRejections, stringDoc, stringKind, stringSteps, stringZod } from "./string";

/** The longest long text takes when the spec says nothing. */
export const TEXT_MAX_LENGTH = 10000;

/** The field with its default maxLength written in, so every check reads one number. */
export const withMax = (f: ModelField, max = TEXT_MAX_LENGTH): ModelField => (f.maxLength === undefined && !f.unique ? { ...f, maxLength: max } : f);

export const textKind: FieldKind = {
  ...stringKind,
  id: "text",
  zod: (f) => stringZod(withMax(f)),
  limits: (f) => lengthLimits(withMax(f)),
  python: (f) => ({ returns: "str", doc: stringDoc(f), steps: stringSteps(withMax(f)), ret: "value" }),
  control: () => "textarea",
  rejections: (f) => [...blankRejection(f), ...lengthRejections(withMax(f))],
  normalizations: (f): Normalization[] => [{ title: `${f.name} keeps its line breaks`, send: "first line\nsecond line\n\nfourth", expect: "first line\nsecond line\n\nfourth" }],
};
