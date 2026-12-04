// The integer kind: a whole number within 32 bits (Postgres integer). Its checks are the number kind's, with `.int()`.
import type { FieldKind } from "../kind-support";
import { numberKind } from "./number";

export const integerKind: FieldKind = {
  ...numberKind,
  id: "integer",
  range: "integer",
  types: { drizzle: "integer", sqlalchemy: "Integer", python: "int" },
};
