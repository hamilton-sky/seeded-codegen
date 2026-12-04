// The email kind: a string that looks like an email (v2's rule).
import { type FieldKind, msg, zodError } from "../kind-support";
import { blankRejection, lengthRejections, stringDoc, stringKind, stringSteps, stringZod } from "./string";

/** v2's email rule, written as a regex literal. */
const EMAIL = String.raw`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`;

export const emailKind: FieldKind = {
  ...stringKind,
  id: "email",
  zod: (f) => `${stringZod(f)}.regex(${EMAIL}, ${zodError(msg.email(f))})`,
  python: (f) => ({ returns: "str", doc: stringDoc(f), steps: [...stringSteps(f), { when: "not rules.is_email(value)", message: msg.email(f) }], ret: "value" }),
  control: () => "email",
  sampleTs: () => "`user${n}@example.com`",
  samplePy: () => `"user" + str(n) + "@example.com"`,
  sampleValue: (_f, n) => `user${n}@example.com`,
  rejections: (f) => [...blankRejection(f), ...lengthRejections(f)],
};
