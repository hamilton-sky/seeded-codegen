// The boolean kind: true or false.
import { declaresCustom } from "../api-model";
import { type FieldKind, msg, typedZod } from "../kind-support";

export const booleanKind: FieldKind = {
  id: "boolean",
  zod: (f) => typedZod(f, "boolean"),
  types: { drizzle: "boolean", sqlalchemy: "Boolean", python: "bool" },
  limits: () => [],
  python: (f) => ({ returns: "bool", doc: `${f.name}: true or false.`, steps: [{ when: "not isinstance(value, bool)", message: msg.wrongType(f) }], ret: "value" }),
  control: () => "boolean",
  // On a resource with hand-written hooks or actions, a non-unique boolean with a default is sampled at its default: a
  // flag such as `archived` is what the person's rules key on, and the sample rows must be the ordinary case.
  sampleTs: (f, r) => (f.unique ? "n % 2 === 0" : declaresCustom(r) && typeof f.default === "boolean" ? String(f.default) : "true"),
  samplePy: (f, r) => (f.unique ? "n % 2 == 0" : declaresCustom(r) && typeof f.default === "boolean" ? (f.default ? "True" : "False") : "True"),
  sampleValue: () => true,
  rejections: () => [],
};
