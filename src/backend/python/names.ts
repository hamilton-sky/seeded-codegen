// Names the generated Python backend derives from the spec. Column and table names are the TypeScript app's
// (src/backend/names.ts), so both apps' databases look the same; module and attribute names are safe Python.
import type { ModelResource } from "../../model/api-model";
import { columnOf, idColumnOf, idKindOf, kebab, snake, tableNameOf, tableSqlName } from "../../shared/naming";

export { columnOf, idColumnOf, idKindOf, snake, tableNameOf, tableSqlName };

/** Python's keywords (keyword.kwlist on 3.13): a name that is one takes a trailing `_`. */
export const PYTHON_KEYWORDS: ReadonlySet<string> = new Set(
  ("False None True and as assert async await break class continue def del elif else except finally for from global if " +
    "import in is lambda nonlocal not or pass raise return try while with yield").split(" "),
);

/**
 * Names a field attribute of a generated Pydantic model must not take: BaseModel's own public attributes (Pydantic
 * refuses a field that shadows one), and the names the generated model files use in annotations and code.
 */
export const MODEL_TAKEN: ReadonlySet<string> = new Set([
  "construct", "copy", "dict", "from_orm", "json", "model_computed_fields", "model_config", "model_construct",
  "model_copy", "model_dump", "model_dump_json", "model_extra", "model_fields", "model_fields_set", "model_json_schema",
  "model_parametrized_name", "model_post_init", "model_rebuild", "model_validate", "model_validate_json",
  "model_validate_strings", "parse_file", "parse_obj", "parse_raw", "schema", "schema_json", "update_forward_refs",
  "validate", "str", "int", "float", "bool", "object", "datetime", "typing", "pydantic", "rules",
]);

/** A name with a trailing `_` when Python reserves it. */
export const safe = (name: string, taken: ReadonlySet<string> = new Set()): string =>
  PYTHON_KEYWORDS.has(name) || taken.has(name) ? `${name}_` : name;

/**
 * Names a resource's module must not take: every name server/tables/__init__.py binds. Importing the submodule
 * `server.tables.<module>` sets that attribute on the package, so a module named `metadata` would replace the MetaData.
 */
export const PACKAGE_TAKEN: ReadonlySet<string> = new Set(["metadata", "new_id", "now", "uuid", "datetime", "UTC", "sa", "IntId"]);

/** A resource's module: its name in snake case, `OrderLine` -> `order_line`, `Class` -> `class_`, `Metadata` -> `metadata_`. */
export const moduleName = (r: Pick<ModelResource, "name">): string => safe(kebab(r.name).replace(/-/g, "_"), PACKAGE_TAKEN);

/** A field's Python attribute on the generated models: `teamId` -> `team_id`, `from` -> `from_`, `json` -> `json_`. */
export const attrName = (field: string): string => safe(snake(field), MODEL_TAKEN);

/** A field's column (as the TypeScript app names it): `teamId` -> `team_id`. */
export const columnName = (field: string): string => snake(field);

/** A resource's table variable in server/tables/<module>.py: the SQL table name, `order-lines` -> `order_lines`. */
export const tableVar = (r: Pick<ModelResource, "path">): string => safe(tableSqlName(r.path));

/**
 * A Python string literal. JSON's escapes are all Python escapes and JSON.stringify never writes `\/`, so a JSON
 * string is a valid Python `str` literal with the same value.
 */
export const pyStr = (s: string): string => JSON.stringify(s);

/** A Python number literal with the value JavaScript's String(n) gives (`1e+21`, `0.5`, `-3`). */
export const pyNum = (n: number): string => (Object.is(n, -0) ? "0" : String(n));

/** A function name from a test title: lower-case words joined by `_`, made unique by a counter. */
export function testName(title: string, used: Set<string>): string {
  const base = `test_${title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")}`.replace(/_+$/, "");
  let name = base;
  for (let i = 2; used.has(name); i++) name = `${base}_${i}`;
  used.add(name);
  return name;
}

/**
 * The names of one `from <module> import ...`, in the order ruff's isort wants them: CONSTANTS, then Classes, then
 * everything else, each group compared without case.
 */
export function importNames(names: Iterable<string>): string {
  const rank = (n: string): number => (/^[A-Z0-9_]+$/.test(n) && /[A-Z]/.test(n) ? 0 : /^[A-Z]/.test(n) ? 1 : 2);
  const key = (n: string): string => `${rank(n)}${n.toLowerCase()}`;
  return [...new Set(names)].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0)).join(", ");
}

/**
 * `from <module> import <names>` as the lines ruff's formatter keeps: one line, or, past 120 characters, the names in
 * parentheses one to a line with a trailing comma.
 */
export function fromImport(module: string, names: Iterable<string>): string[] {
  const list = importNames(names);
  const line = `from ${module} import ${list}`;
  if (line.length <= 120) return [line];
  return [`from ${module} import (`, ...list.split(", ").map((n) => `    ${n},`), `)`];
}
