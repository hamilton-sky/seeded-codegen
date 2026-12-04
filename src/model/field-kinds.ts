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
import { emailKind } from "./kinds/email";
import { enumKind } from "./kinds/enum";
import { integerKind } from "./kinds/integer";
import { numberKind } from "./kinds/number";
import { stringKind } from "./kinds/string";

export const KINDS: Record<KindId, FieldKind> = {
  string: stringKind,
  number: numberKind,
  integer: integerKind,
  boolean: booleanKind,
  date: dateKind,
  email: emailKind,
  enum: enumKind,
};

/** The kind of a field: `values` makes it an enum, `format` a date or an email, else its type. */
export function kindOf(f: ModelField): FieldKind {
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
