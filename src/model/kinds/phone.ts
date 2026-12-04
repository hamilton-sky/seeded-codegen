// The phone kind: a phone number as written, 7 to 20 characters of digits, spaces and + - ( ) . with at least 7 digits. No
// country rules. A `tel:` link in lists and details, `type="tel"` in forms.
import { type FieldKind, msg, zodError } from "../kind-support";
import { blankRejection, stringDoc, stringKind, stringSteps, stringZod } from "./string";

export const phoneKind: FieldKind = {
  ...stringKind,
  id: "phone",
  runtime: true,
  zodImports: ["isPhone"],
  zod: (f) => `${stringZod(f)}.refine(isPhone, ${zodError(msg.phone(f))})`,
  limits: () => [],
  python: (f) => ({ returns: "str", doc: stringDoc(f), steps: [...stringSteps(f), { when: "not kinds.is_phone(value)", message: msg.phone(f) }], ret: "value" }),
  control: () => "tel",
  sampleTs: () => "`+44 20 7946 ${String(n % 10000).padStart(4, \"0\")}`",
  samplePy: () => `"+44 20 7946 " + str(n % 10000).zfill(4)`,
  sampleValue: (_f, n) => `+44 20 7946 ${String(n % 10000).padStart(4, "0")}`,
  rejections: (f) => [...blankRejection(f), { family: "format", title: `a ${f.name} that is not a phone number is 400`, values: ["12345", "call me maybe", "+44 20 7946 0000 1234 5678", "1234-ABC-5678"] }],
};
