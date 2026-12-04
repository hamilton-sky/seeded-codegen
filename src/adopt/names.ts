// Name mapping for adopt: an existing database's or API's names to the spec's. The spec's own naming functions
// (src/shared/naming.ts) give the way back, which is how emit knows when a `table` or `column` key is needed.
import { snake, tableSqlName } from "../shared/naming";

const IRREGULAR: Record<string, string> = { people: "person", children: "child", men: "man", women: "woman", mice: "mouse", series: "series", species: "species", news: "news" };

/** `policies` -> `policy`, `order_lines` -> `order_line`: the last word only. Words that do not look plural are kept. */
export function singular(word: string): string {
  const m = /^(.*?)([a-z0-9]+)$/i.exec(word);
  if (!m) return word;
  const head = m[1] ?? "";
  const w = m[2] ?? "";
  const lower = w.toLowerCase();
  let out = w;
  if (IRREGULAR[lower]) out = IRREGULAR[lower]!;
  else if (/(ss|us|is)$/i.test(w)) out = w;
  else if (/(statuses|buses|viruses|bonuses|campuses)$/i.test(w)) out = w.slice(0, -2);
  else if (/[^aeiou]ies$/i.test(w)) out = `${w.slice(0, -3)}y`;
  else if (/(sses|xes|ches|shes|zzes)$/i.test(w)) out = w.slice(0, -2);
  else if (/s$/i.test(w) && w.length > 2) out = w.slice(0, -1);
  return head + out;
}

/** Words of any case style: snake_case, kebab-case, camelCase, PascalCase, with spaces. */
export function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
}

export const pascal = (name: string): string => words(name).map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase()).join("");
export const camel = (name: string): string => {
  const p = words(name).map((w, i) => (i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase())).join("");
  return /^\d/.test(p) ? `f${p}` : p;
};
/** A Pascal-cased word sequence that keeps an all-lower-camel name like `firstName` readable: `firstName` -> `firstName`. */
export const fieldName = (column: string): string => {
  if (/^[a-z][A-Za-z0-9]*$/.test(column) && !column.includes("_")) return column;
  return camel(column);
};
export const kebabPath = (name: string): string => words(name).map((w) => w.toLowerCase()).join("-");

/** The resource name for a table or collection: `order_lines` -> `OrderLine`. */
export const resourceName = (table: string): string => {
  const p = pascal(singular(table));
  return /^\d/.test(p) ? `R${p}` : p;
};

/** True when the generator, given `path`, would name the table `table` on its own (so no `table` key is needed). */
export const tableFollowsPath = (path: string, table: string): boolean => tableSqlName(path) === table;
/** True when the generator, given the field name, would name the column `column`. */
export const columnFollowsField = (field: string, column: string): boolean => snake(field) === column;

export const PATH_RE = /^[a-z][a-z0-9-]*$/;
export const FIELD_RE = /^[a-z][A-Za-z0-9]*$/;
