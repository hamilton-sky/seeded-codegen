// The words of every validation message, in one place so both backends say the same thing. Messages follow GOV.UK's
// error-message pattern: they name the field by its label ("Quantity", not `quantity`), say what to do or what is
// allowed, start with a capital and end with no full stop. Built from labels:
//   Enter an incident date · Choose a policy · Quantity must be 1 or more · Quantity must be between 1 and 99 ·
//   Email must be an email address, like name@example.com · A shipment with this reference already exists
import { label } from "../shared/naming";
import type { ModelField, ModelResource } from "./api-model";

/** "a" or "an" before a word, by how the word sounds (a user, an hour, an order). */
export function article(word: string): string {
  if (/^(uni|use|usu|eu|one|once)/i.test(word)) return "a";
  if (/^(hour|honest|honou?r|heir)/i.test(word)) return "an";
  return /^[aeiou]/i.test(word) ? "an" : "a";
}

/** A label inside a sentence: `Incident date` -> `incident date`, but `SKU` and `VAT number` keep their capitals. */
export const lower = (text: string): string => (/^[A-Z][a-z]/.test(text) || text.length === 1 ? text.charAt(0).toLowerCase() + text.slice(1) : text);

/** The label of a field: its `label`, else its name split into words (`incidentDate` -> `Incident date`); a ref takes its parent's. */
export function fieldLabel(f: Pick<ModelField, "name" | "label" | "isRef">): string {
  if (f.isRef) return label(f.isRef.resource);
  return f.label ?? label(f.name);
}

/** The singular of a resource in a sentence: `OrderLine` -> `order line`. */
export const singular = (r: Pick<ModelResource, "name">): string => lower(label(r.name));

/** A count and its noun: `1 character`, `5 characters`. */
const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? "" : "s"}`;

type Named = Pick<ModelField, "name" | "label" | "isRef">;

/** A value is missing or blank: `Enter an incident date`; `Choose a policy` for a ref or a list of values. */
export function required(f: Named & Pick<ModelField, "values" | "type">): string {
  const noun = lower(fieldLabel(f));
  if (f.type === "boolean") return `Choose yes or no for ${noun}`;
  if (f.type === "tags") return `Add at least one tag to ${noun}`;
  const verb = f.isRef || f.values || f.type === "file" || f.type === "image" ? "Choose" : "Enter";
  return `${verb} ${article(noun)} ${noun}`;
}

/** A value of the wrong JSON type. */
export function wrongType(f: Named & Pick<ModelField, "type">): string {
  const L = fieldLabel(f);
  switch (f.type) {
    case "number":
      return `${L} must be a number`;
    case "integer":
      return `${L} must be a whole number`;
    case "boolean":
      return `${L} must be true or false`;
    case "percent":
      return `${L} must be a number`;
    case "money":
      return `${L} must be an amount written as text, like "12.50"`;
    case "tags":
      return `${L} must be a list of tags`;
    default:
      return `${L} must be text`;
  }
}

export const nul = (f: Named): string => `${fieldLabel(f)} can't contain a null character`;
export const email = (f: Named): string => `${fieldLabel(f)} must be an email address, like name@example.com`;
export const date = (f: Named): string => `${fieldLabel(f)} must be a real date, written like 2030-01-31`;
export const datetime = (f: Named): string => `${fieldLabel(f)} must be a real date and time, written like 2031-04-10T09:30:00Z`;
export const datetimeZone = (f: Named): string => `${fieldLabel(f)} needs a time zone, like 2031-04-10T09:30:00Z`;
export const url = (f: Named): string => `${fieldLabel(f)} must be a web address starting with http:// or https://`;
export const phone = (f: Named): string => `${fieldLabel(f)} must be a phone number, like +44 20 7946 0000`;
/** An amount with more decimals than its currency has, or not an amount at all. */
export const moneyDecimals = (f: Named, scale: number): string => (scale === 0 ? `${fieldLabel(f)} must be a whole amount` : `${fieldLabel(f)} can have at most ${count(scale, "decimal")}`);
export const money = (f: Named, scale: number): string => `${fieldLabel(f)} must be an amount like ${scale === 0 ? "12" : `12.${"5".padEnd(scale, "0")}`}`;
export const moneyTooBig = (f: Named): string => `${fieldLabel(f)} is too large`;
export const percentDecimals = (f: Named): string => `${fieldLabel(f)} can have at most 2 decimals`;
/** Tags: the message with `{tag}` where the offending tag goes (the apps fill it in). */
export const tagNotOne = (f: Named, values: string[]): string => `${fieldLabel(f)}: "{tag}" is not one of ${values.join(", ")}`;
export const tagLength = (f: Named): string => `${fieldLabel(f)}: each tag must be 1 to 40 characters`;
export const minItems = (f: Named, n: number): string => `${fieldLabel(f)} needs at least ${count(n, "tag")}`;
export const maxItems = (f: Named, n: number): string => `${fieldLabel(f)} can have at most ${count(n, "tag")}`;
export const oneOf = (f: Named, values: string[]): string => `${fieldLabel(f)} must be one of: ${values.join(", ")}`;
export const minLength = (f: Named, n: number): string => `${fieldLabel(f)} needs at least ${count(n, "character")}`;
export const maxLength = (f: Named, n: number): string => `${fieldLabel(f)} can be at most ${count(n, "character")}`;
export const immutable = (f: Named): string => `${fieldLabel(f)} can't be changed`;

/** A bound of a number field: where it comes from (the spec, or the 32 bits an integer holds) and whether it is allowed. */
export type Bound = { value: number; inclusive: boolean; implicit: boolean };

/**
 * The message of the lower or upper bound failing, in the field's words: `Quantity must be between 1 and 99` when
 * both bounds are the spec's and inclusive, else `Quantity must be 1 or more`, `Length must be more than 0`,
 * `Discount must be less than 100`.
 */
export function boundMessage(f: Named, side: "lower" | "upper", bounds: { lower?: Bound; upper?: Bound }): string {
  const L = fieldLabel(f);
  const { lower: lo, upper: hi } = bounds;
  const own = side === "lower" ? lo! : hi!;
  if (lo && hi && lo.inclusive && hi.inclusive && !lo.implicit && !hi.implicit) return `${L} must be between ${lo.value} and ${hi.value}`;
  if (side === "lower") return own.inclusive ? `${L} must be ${own.value} or more` : `${L} must be more than ${own.value}`;
  return own.inclusive ? `${L} must be ${own.value} or less` : `${L} must be less than ${own.value}`;
}

/** How a `compare` rule reads, for dates and for numbers: `End date must be after start date`. */
const PHRASES: Record<string, { date: string; number: string }> = {
  lt: { date: "before", number: "less than" },
  lte: { date: "on or before", number: "no more than" },
  gt: { date: "after", number: "more than" },
  gte: { date: "on or after", number: "at least" },
  ne: { date: "different from", number: "different from" },
};

/** The message of a field-vs-field rule: the spec's own `message`, else `<Left> must be <phrase> <right>`. */
export function compareMessage(left: Named & Pick<ModelField, "format" | "type">, op: string, right: Named, message?: string): string {
  if (message) return message;
  const phrase = PHRASES[op]![left.format === "date" || left.type === "datetime" ? "date" : "number"];
  return `${fieldLabel(left)} must be ${phrase} ${lower(fieldLabel(right))}`;
}

/** A unique value taken: `A shipment with this reference already exists`. */
export const unique = (r: Pick<ModelResource, "name">, f: Named): string => {
  const noun = singular(r);
  const a = article(noun);
  const own = lower(fieldLabel(f));
  const what = own.startsWith(`${noun} `) && own.length > noun.length + 1 ? own.slice(noun.length + 1) : own; // "shipment reference" on a shipment
  return `${a.charAt(0).toUpperCase()}${a.slice(1)} ${noun} with this ${what} already exists`;
};

/** A ref that names no row: `There is no policy with that id`. */
export const noParent = (parent: Pick<ModelResource, "name">): string => `There is no ${singular(parent)} with that id`;

/** A parent that cannot be deleted while it has children: `This shipment can't be deleted while it still has packages`. */
export const hasChildren = (parent: Pick<ModelResource, "name">, child: Pick<ModelResource, "path">): string =>
  `This ${singular(parent)} can't be deleted while it still has ${lower(label(child.path))}`;

/** A counter's input that is not a whole number: `Amount must be a whole number`. */
export const counterInput = (input: string): string => `${label(input)} must be a whole number`;
