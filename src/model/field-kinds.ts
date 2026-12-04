// The field-kind registry: what each kind of field (string, number, integer, boolean, date, email, enum) is in every
// target, in one module per kind (src/model/kinds/). The renderers loop over a resource's fields and ask the kind;
// a new kind (Phase 2's date-time, money, long text) is a new file and one line in KINDS, not an edit in every renderer.
//
// A kind answers in each target's own terms: the zod schema, the drizzle and SQLAlchemy column types, the named
// database CHECKs, the Pydantic rules, the UI control, a sample value for tests and screenshots, and the values a
// test sends to be refused. A field's kind is found by kindOf(f): its type, then its format or its values.
import type { ModelField } from "./api-model";
import type { FieldKind, KindId } from "./kind-support";
import { booleanKind } from "./kinds/boolean";
import { dateKind } from "./kinds/date";
import { datetimeKind } from "./kinds/datetime";
import { emailKind } from "./kinds/email";
import { enumKind } from "./kinds/enum";
import { fileKind } from "./kinds/file";
import { imageKind } from "./kinds/image";
import { integerKind } from "./kinds/integer";
import { moneyKind } from "./kinds/money";
import { numberKind } from "./kinds/number";
import { percentKind } from "./kinds/percent";
import { phoneKind } from "./kinds/phone";
import { stringKind } from "./kinds/string";
import { tagsKind } from "./kinds/tags";
import { textKind } from "./kinds/text";
import { urlKind } from "./kinds/url";

export const KINDS: Record<KindId, FieldKind> = {
  string: stringKind,
  number: numberKind,
  integer: integerKind,
  boolean: booleanKind,
  date: dateKind,
  email: emailKind,
  enum: enumKind,
  datetime: datetimeKind,
  text: textKind,
  money: moneyKind,
  url: urlKind,
  phone: phoneKind,
  percent: percentKind,
  tags: tagsKind,
  file: fileKind,
  image: imageKind,
};

/** The kind of a field: `values` makes it an enum, `format` a date or an email, else its type. */
export function kindOf(f: ModelField): FieldKind {
  // The Phase 2 kinds are a type of their own (`type: "money"`); the first five are a string or a number with a format.
  if (f.type in KINDS && f.type !== "string" && f.type !== "number" && f.type !== "integer" && f.type !== "boolean") return KINDS[f.type as KindId];
  if (f.type === "string") {
    if (f.values) return KINDS.enum;
    if (f.format === "date") return KINDS.date;
    if (f.format === "email") return KINDS.email;
    return KINDS.string;
  }
  return KINDS[f.type];
}

/** How the UI edits a field: `ref` for a ref field, else its kind's control. */
export const uiControl = (f: ModelField): string => (f.isRef ? "ref" : kindOf(f).control(f));


export * from "./kind-support";

/** Whether any field of the model is of a kind that brings runtime files (datetime, money, url, phone, percent, tags). */
export const usesRuntimeKinds = (model: { resources: { allFields: ModelField[]; serverFields: ModelField[] }[] }): boolean =>
  model.resources.some((r) => [...r.allFields, ...r.serverFields].some((f) => kindOf(f).runtime === true));

/**
 * The type an exact-match filter parses `?<field>=` as (backend-runtime/list.ts): a number, a boolean or text. Url and phone are
 * text and a percent is a number; datetime, money, long text and tags have no exact-match filter (validate-kinds.ts says so).
 */
export const filterType = (f: ModelField): "string" | "number" | "integer" | "boolean" => (f.type === "percent" ? "number" : f.type === "url" || f.type === "phone" ? "string" : (f.type as "string" | "number" | "integer" | "boolean"));
