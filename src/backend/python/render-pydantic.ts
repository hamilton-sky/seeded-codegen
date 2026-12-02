// Renders server/models/<module>.py: the Pydantic v2 row model <T> and the create, replace and update inputs of one
// resource. The inputs check a body with the TypeScript app's zod rules and messages (src/backend/render-zod.ts),
// field by field in declaration order (fields, then refs), the first failing rule first. The type checks are exact
// JSON ones, written as the model's own validator rather than Pydantic's strict mode (which refuses 1.0 for an int,
// as zod does not): a bool is not a number, 1.0 is the integer 1, null is a wrong type.
import type { ApiModel, ModelResource, ModelField } from "../../model/api-model";
import { INT_MAX, INT_MIN } from "../../shared/constants";
import { PY_BACKEND_DOCSTRING } from "../../shared/headers";
import { attrName, columnName, pyNum, pyStr } from "./names";

/** The docstring opener of every generated Python module (src/shared/headers.ts), for the other Python renderers. */
export const HEADER = PY_BACKEND_DOCSTRING;

/** zod's integers are bounded to 32 bits by the TypeScript app (Postgres integer); the Python app keeps the bound. */
export { INT_MAX, INT_MIN };

/** The longest unique string a caller may send, as in the TypeScript app. */
const UNIQUE_MAX = 800;

const PY_TYPE = { string: "str", number: "float", integer: "int", boolean: "bool" } as const;

type Mode = "create" | "replace" | "update";

/** The check function of one field: `_check_<attr>`. */
const checkName = (f: ModelField): string => `_check_${attrName(f.name)}`;

/** The bounds zod checks for a number field: an integer's are clamped to 32 bits. */
export function bounds(f: ModelField): { min?: number; max?: number } {
  if (f.type !== "integer") return { min: f.min, max: f.max };
  return { min: Math.max(f.min ?? INT_MIN, INT_MIN), max: Math.min(f.max ?? INT_MAX, INT_MAX) };
}

/** `_check_<attr>(value)`: the field's rules in zod's order; returns the value to keep (an integer as an int). */
function checkFunction(f: ModelField): string[] {
  const n = f.name;
  const fail = (message: string): string => `        raise rules.rule(${pyStr(message)})`;
  const lines: string[] = [];
  const when = (condition: string, message: string): void => {
    lines.push(`    if ${condition}:`, fail(message));
  };
  switch (f.type) {
    case "string": {
      lines.push(``, ``, `def ${checkName(f)}(value: object) -> str:`, `    """${n}: the TypeScript app's rules, first failing first."""`);
      when("not isinstance(value, str)", `${n} must be a string`);
      when(`"\\0" in value`, `${n} must not contain a NUL character`);
      if (f.unique) when(`rules.js_length(value) > ${UNIQUE_MAX}`, `${n} must be at most ${UNIQUE_MAX} characters`);
      if (f.required) when("rules.js_blank(value)", `${n} must not be blank`);
      if (f.format === "email") when("not rules.is_email(value)", `${n} must be an email`);
      if (f.format === "date") when("not rules.is_date(value)", `${n} must be a date written YYYY-MM-DD`);
      if (f.values) when(`value not in (${f.values.map(pyStr).join(", ")}${f.values.length === 1 ? "," : ""})`, `${n} must be one of ${f.values.join(", ")}`);
      lines.push(`    return value`);
      return lines;
    }
    case "number":
    case "integer": {
      const { min, max } = bounds(f);
      lines.push(``, ``, `def ${checkName(f)}(value: object) -> int | float:`, `    """${n}: the TypeScript app's rules, first failing first."""`);
      when("not rules.is_number(value)", `${n} must be a number`);
      if (f.type === "integer") when("not rules.is_safe_integer(value)", `${n} must be an integer`);
      if (min !== undefined) when(`value < ${pyNum(min)}`, `${n} must be at least ${min}`);
      if (max !== undefined) when(`value > ${pyNum(max)}`, `${n} must be at most ${max}`);
      lines.push(f.type === "integer" ? `    return rules.whole(value)` : `    return value`);
      return lines;
    }
    case "boolean":
      lines.push(``, ``, `def ${checkName(f)}(value: object) -> bool:`, `    """${n}: true or false."""`);
      when("not isinstance(value, bool)", `${n} must be true or false`);
      lines.push(`    return value`);
      return lines;
  }
}

/** The server-set fields a body may hold (a state machine's field, readOnly fields): checked when sent, then dropped. */
export const checkedServerFields = (r: ModelResource): ModelField[] => r.serverFields.filter((f) => f.server === "state" || f.server === "readOnly");

/** Whether a checked server-set field is kept in a mode's input: an editable state field, in replace and update. */
const keptServerField = (r: ModelResource, f: ModelField, mode: Mode): boolean => f.server === "state" && r.sm?.editable === true && mode !== "create";

/** Whether a field is in the model of a mode at all: an immutable field cannot be sent to replace or update. */
const inMode = (f: ModelField, mode: Mode): boolean => mode === "create" || !f.immutable;

/** Whether a field of a mode's model must be sent. */
function mustSend(f: ModelField, mode: Mode): boolean {
  if (mode === "create") return f.required;
  if (mode === "replace") return !f.optional;
  return false;
}

/** `pydantic.Field(...)` arguments: aliases only where the name differs from the attribute. */
function fieldArgs(attr: string, validation: string, serialization: string, withDefault: boolean): string {
  const args = [
    ...(withDefault ? ["default=None"] : []),
    ...(validation !== attr ? [`validation_alias=${pyStr(validation)}`] : []),
    ...(serialization !== attr ? [`serialization_alias=${pyStr(serialization)}`] : []),
  ];
  if (!args.length) return withDefault ? " = None" : "";
  if (args.length === 1 && withDefault) return " = None";
  return ` = pydantic.Field(${args.join(", ")})`;
}

const HTTP_PATH = (r: ModelResource, mode: Mode): string =>
  mode === "create" ? `POST /${r.path}` : mode === "replace" ? `PUT /${r.path}/:id` : `PATCH /${r.path}/:id`;

/** One input model: the fields a mode takes (JSON names in, column names out) and its rules. */
function inputModel(r: ModelResource, mode: Mode): string[] {
  const cls = `${mode[0]!.toUpperCase()}${mode.slice(1)}${r.name}`;
  const fields = r.allFields.filter((f) => inMode(f, mode));
  const out: string[] = [
    ``,
    ``,
    `class ${cls}(pydantic.BaseModel):`,
    `    """The body of ${HTTP_PATH(r, mode)}: model_dump(by_alias=True, exclude_unset=True) gives the columns sent."""`,
    ``,
    `    model_config = _CONFIG`,
    ``,
  ];
  const kept = checkedServerFields(r).filter((f) => keptServerField(r, f, mode));
  for (const f of fields) {
    const attr = attrName(f.name);
    const send = mustSend(f, mode);
    out.push(`    ${attr}: ${PY_TYPE[f.type]}${send ? "" : " | None"}${fieldArgs(attr, f.name, columnName(f.name), !send)}`);
  }
  for (const f of kept) {
    const attr = attrName(f.name);
    out.push(`    ${attr}: ${PY_TYPE[f.type]} | None${fieldArgs(attr, f.name, columnName(f.name), true)}`);
  }
  if (fields.length || kept.length) out.push(``);
  out.push(
    `    @pydantic.model_validator(mode="before")`,
    `    @classmethod`,
    `    def _rules(cls, data: typing.Any) -> typing.Any:`,
    `        """Every field in declaration order, the first failing rule first; returns only the fields it knows."""`,
    `        if not isinstance(data, dict):`,
    `            return data`,
    `        checked: dict[str, typing.Any] = {}`,
  );
  for (const f of r.allFields) {
    const key = pyStr(f.name);
    if (!inMode(f, mode)) {
      out.push(`        if ${key} in data:`, `            raise rules.rule(${pyStr(`${f.name} cannot be changed`)})`);
      continue;
    }
    out.push(`        if ${key} in data:`, `            checked[${key}] = ${checkName(f)}(data[${key}])`);
    if (mustSend(f, mode)) out.push(`        else:`, `            raise rules.rule(${pyStr(`${f.name} is required`)})`);
  }
  // A server-set field sent anyway is checked (a value that is not valid is a 400), then dropped unless it is kept.
  for (const f of checkedServerFields(r)) {
    const key = pyStr(f.name);
    const check = `${checkName(f)}(data[${key}])`;
    out.push(`        if ${key} in data:`, keptServerField(r, f, mode) ? `            checked[${key}] = ${check}` : `            ${check}`);
  }
  out.push(`        return checked`);
  return out;
}

/** The row model: every column, read from a query row (column names) and written as the API's JSON (field names). */
function rowModel(r: ModelResource): string[] {
  // Every column: the client fields, then the server-set ones (state, readOnly, computed), as the table has them.
  const columns = [...r.allFields, ...r.serverFields];
  const numbers = columns.filter((f) => f.type === "number");
  const out: string[] = [
    ``,
    ``,
    `class ${r.name}(pydantic.BaseModel):`,
    `    """A ${r.name} row: \`${r.name}.model_validate(row._mapping)\` reads one; model_dump(by_alias=True) writes the JSON."""`,
    ``,
    `    model_config = _CONFIG`,
    ``,
    `    id: str`,
    `    created_at: datetime.datetime = pydantic.Field(serialization_alias="createdAt")`,
  ];
  for (const f of columns) {
    const attr = attrName(f.name);
    out.push(`    ${attr}: ${PY_TYPE[f.type]}${f.optional ? " | None" : ""}${fieldArgs(attr, columnName(f.name), f.name, false)}`);
  }
  out.push(
    ``,
    `    @pydantic.field_serializer("created_at")`,
    `    def _created_at(self, value: datetime.datetime) -> str:`,
    `        """As JavaScript's toISOString() writes it."""`,
    `        return rules.iso_utc(value)`,
  );
  if (numbers.length) {
    out.push(
      ``,
      `    @pydantic.field_serializer(${numbers.map((f) => pyStr(attrName(f.name))).join(", ")})`,
      `    def _numbers(self, value: float | None) -> float | int | None:`,
      `        """A whole number as JavaScript writes it: 5, not 5.0."""`,
      `        return None if value is None else rules.js_number(value)`,
    );
  }
  return out;
}

export function renderPydantic(r: ModelResource, _model: ApiModel): string {
  const out: string[] = [
    HEADER,
    ``,
    `${r.name}: the row model and the create, replace and update inputs, with the TypeScript app's rules and messages.`,
    `"""`,
    ``,
    `import datetime`,
    `import typing`,
    ``,
    `import pydantic`,
    ``,
    `from server import http as rules`,
    ``,
    `_CONFIG = pydantic.ConfigDict(validate_by_name=True, validate_by_alias=True, protected_namespaces=())`,
  ];
  for (const f of [...r.allFields, ...checkedServerFields(r)]) out.push(...checkFunction(f));
  out.push(...rowModel(r));
  for (const mode of ["create", "replace", "update"] as const) out.push(...inputModel(r, mode));
  return `${out.join("\n")}\n`;
}
