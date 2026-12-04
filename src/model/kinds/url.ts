// The url kind: a web address, http or https, as written. A string with at most 2,048 characters (800 when unique, as any
// indexed string); a link in lists and details, `type="url"` in forms.
import { type FieldKind, msg, type PyStep, zodError } from "../kind-support";
import { blankRejection, lengthLimits, lengthRejections, stringDoc, stringKind, stringSteps, stringZod } from "./string";
import { withMax } from "./text";

export const URL_MAX_LENGTH = 2048;

const BAD = ["ftp://example.com/file", "example.com", "http://", "javascript:alert(1)", "https://exa mple.com"];

export const urlKind: FieldKind = {
  ...stringKind,
  id: "url",
  runtime: true,
  zodImports: ["isUrl"],
  zod: (f) => `${stringZod(withMax(f, URL_MAX_LENGTH))}.refine(isUrl, ${zodError(msg.url(f))})`,
  limits: (f) => lengthLimits(withMax(f, URL_MAX_LENGTH)),
  python: (f) => ({
    returns: "str",
    doc: stringDoc(f),
    steps: [...stringSteps(withMax(f, URL_MAX_LENGTH)), { when: "not kinds.is_url(value)", message: msg.url(f) } as PyStep],
    ret: "value",
  }),
  control: () => "url",
  sampleTs: (f) => `\`https://example.com/${f.name}-\${n}\``,
  samplePy: (f) => `"https://example.com/${f.name}-" + str(n)`,
  sampleValue: (f, n) => `https://example.com/${f.name}-${n}`,
  rejections: (f) => [...blankRejection(f), ...lengthRejections(withMax(f, URL_MAX_LENGTH)), { family: "format", title: `a ${f.name} that is not a web address is 400`, values: BAD }],
};
