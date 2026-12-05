// Renders server/models/<module>.py: the Pydantic v2 row model <T> and the create, replace and update inputs of one
// resource. The inputs check a body with the TypeScript app's zod rules and messages (src/backend/render-zod.ts),
// field by field in declaration order (fields, then refs), the first failing rule first. The type checks are exact
// JSON ones, written as the model's own validator rather than Pydantic's strict mode (which refuses 1.0 for an int,
// as zod does not): a bool is not a number, 1.0 is the integer 1, null is a wrong type.
import { hasWorkspaces, type ApiModel, type ModelResource, type ModelField } from "../../model/api-model";
import { INT_MAX, INT_MIN } from "../../shared/constants";
import { compareRules, PY_BREAKS } from "../../model/compare";
import { kindOf, msg } from "../../model/field-kinds";
import { fileFieldsOf } from "../../model/files";
import { PY_BACKEND_DOCSTRING } from "../../shared/headers";
import { attrName, columnName, pyNum, pyStr } from "./names";

/** The docstring opener of every generated Python module (src/shared/headers.ts), for the other Python renderers. */
export const HEADER = PY_BACKEND_DOCSTRING;

/** zod's integers are bounded to 32 bits by the TypeScript app (Postgres integer); the Python app keeps the bound. */
export { INT_MAX, INT_MIN };

type Mode = "create" | "replace" | "update";

/** The check function of one field: `_check_<attr>`. */
const checkName = (f: ModelField): string => `_check_${attrName(f.name)}`;

/** `_check_<attr>(value)`: the field's rules in zod's order (its kind's, src/model/kinds/); returns the value to keep. */
function checkFunction(f: ModelField): string[] {
  const k = kindOf(f).python(f);
  return [
    ``,
    ``,
    `def ${checkName(f)}(value: object) -> ${k.returns}:`,
    `    """${k.doc}"""`,
    ...k.steps.flatMap((step) => [`    if ${step.when}:`, `        raise rules.rule(${step.messageExpr ?? pyStr(step.message)}, ${pyStr(f.name)})`]),
    `    return ${k.ret}`,
  ];
}

/**
 * `crossed(row)`: the first rule between two fields that a row (JSON names) breaks, as `(message, field)`, else None; a
 * rule with an empty side holds. The input models call it on the body, and the PATCH route on the merged row.
 */
function crossedFunction(r: ModelResource): string[] {
  const rules = compareRules(r);
  if (!rules.length) return [];
  return [
    ``,
    ``,
    `def crossed(row: dict[str, typing.Any]) -> tuple[str, str] | None:`,
    `    """The first rule between two fields that a row breaks, as (message, field); a rule with an empty side holds."""`,
    ...rules.flatMap((x) => [
      `    if row.get(${pyStr(x.left.name)}) is not None and row.get(${pyStr(x.right.name)}) is not None and row[${pyStr(x.left.name)}] ${PY_BREAKS[x.op]} row[${pyStr(x.right.name)}]:`,
      `        return ${pyStr(x.message)}, ${pyStr(x.left.name)}`,
    ]),
    `    return None`,
  ];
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
    out.push(`    ${attr}: ${kindOf(f).types.python}${send ? "" : " | None"}${fieldArgs(attr, f.name, columnName(f.name), !send)}`);
  }
  for (const f of kept) {
    const attr = attrName(f.name);
    out.push(`    ${attr}: ${kindOf(f).types.python} | None${fieldArgs(attr, f.name, columnName(f.name), true)}`);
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
      out.push(`        if ${key} in data:`, `            raise rules.rule(${pyStr(msg.immutable(f))}, ${key})`);
      continue;
    }
    out.push(`        if ${key} in data:`, `            checked[${key}] = ${checkName(f)}(data[${key}])`);
    if (mustSend(f, mode)) out.push(`        else:`, `            raise rules.rule(${pyStr(msg.required(f))}, ${key})`);
  }
  // A server-set field sent anyway is checked (a value that is not valid is a 400), then dropped unless it is kept.
  for (const f of checkedServerFields(r)) {
    const key = pyStr(f.name);
    const check = `${checkName(f)}(data[${key}])`;
    out.push(`        if ${key} in data:`, keptServerField(r, f, mode) ? `            checked[${key}] = ${check}` : `            ${check}`);
  }
  if (compareRules(r).length) out.push(`        broken = crossed(checked)`, `        if broken is not None:`, `            raise rules.rule(*broken)`);
  out.push(`        return checked`);
  return out;
}

/** The row model: every column, read from a query row (column names) and written as the API's JSON (field names). */
function rowModel(r: ModelResource, workspaces: boolean): string[] {
  // Every column: the client fields, then the server-set ones (state, readOnly, computed), as the table has them.
  const columns = [...r.allFields, ...r.serverFields];
  const numbers = columns.filter((f) => f.type === "number" || f.type === "percent");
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
    // With workspaces every row says which workspace it belongs to, as the TypeScript app's rows do.
    ...(workspaces ? [`    workspace_id: str = pydantic.Field(serialization_alias="workspaceId")`] : []),
  ];
  for (const f of columns) {
    const attr = attrName(f.name);
    out.push(`    ${attr}: ${kindOf(f).types.python}${f.optional ? " | None" : ""}${fieldArgs(attr, columnName(f.name), f.name, false)}`);
  }
  if (r.archive) out.push(`    archived_at: datetime.datetime | None = pydantic.Field(default=None, serialization_alias="archivedAt")`);
  out.push(
    ``,
    `    @pydantic.field_serializer("created_at")`,
    `    def _created_at(self, value: datetime.datetime) -> str:`,
    `        """As JavaScript's toISOString() writes it."""`,
    `        return rules.iso_utc(value)`,
  );
  if (r.archive)
    out.push(
      ``,
      `    @pydantic.field_serializer("archived_at")`,
      `    def _archived_at(self, value: datetime.datetime | None) -> str | None:`,
      `        """As JavaScript's toISOString() writes it; null while the row is not archived."""`,
      `        return None if value is None else rules.iso_utc(value)`,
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

export function renderPydantic(r: ModelResource, model: ApiModel): string {
  const checks = [...r.allFields, ...checkedServerFields(r)].flatMap((f) => checkFunction(f));
  // The value rules of the kinds beyond text, number and date (server/kinds.py), only when a check function calls them.
  const kinds = checks.some((l) => /\bkinds\.[a-z_]+\(/.test(l));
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
    // ruff's isort joins the plain imports of one module when an `as` import sits between them.
    ...(fileFieldsOf(r).length && kinds ? [`from server import files, kinds`, `from server import http as rules`] : [...(fileFieldsOf(r).length ? [`from server import files`] : []), `from server import http as rules`, ...(kinds ? [`from server import kinds`] : [])]),
    ``,
    `_CONFIG = pydantic.ConfigDict(validate_by_name=True, validate_by_alias=True, protected_namespaces=())`,
  ];
  out.push(...checks);
  out.push(...crossedFunction(r));
  out.push(...rowModel(r, hasWorkspaces(model)));
  for (const mode of ["create", "replace", "update"] as const) out.push(...inputModel(r, mode));
  return `${out.join("\n")}\n`;
}
