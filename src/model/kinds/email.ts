// The email kind: a string that looks like an email (v2's rule).
import type { FieldKind } from "../kind-support";
import { stringDoc, stringKind, stringSteps, stringZod, blankRejection } from "./string";
import { zodError } from "../kind-support";

/** v2's email rule, written as a regex literal. */
const EMAIL = String.raw`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`;

export const emailKind: FieldKind = {
  ...stringKind,
  id: "email",
  zod: (f) => `${stringZod(f)}.regex(${EMAIL}, ${zodError(`${f.name} must be an email`)})`,
  python: (f) => ({ returns: "str", doc: stringDoc(f), steps: [...stringSteps(f), { when: "not rules.is_email(value)", message: `${f.name} must be an email` }], ret: "value" }),
  control: () => "email",
  sampleTs: () => "`user${n}@example.com`",
  samplePy: () => `"user" + str(n) + "@example.com"`,
  sampleValue: (_f, n) => `user${n}@example.com`,
  rejections: blankRejection,
};
