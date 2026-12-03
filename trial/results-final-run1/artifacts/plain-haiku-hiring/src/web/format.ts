import { useQueries } from "@tanstack/react-query";
import { api } from "./api.ts";
import { findResource, type FieldDef, type ResourceDef } from "./resources.ts";

export type Row = { id: string } & Record<string, unknown>;

// "fullName" -> "Full name", "openingId" -> "Opening", "closesOn" -> "Closes on".
export function labelFor(name: string): string {
  const base = name.length > 2 && name.endsWith("Id") ? name.slice(0, -2) : name;
  const words = base.replace(/-/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Every row of a resource, whether the list is an array or a page of { items }.
export async function fetchRows(path: string): Promise<Row[]> {
  const data = await api<Row[] | { items: Row[] }>("GET", `${path}?limit=1000`);
  return Array.isArray(data) ? data : data.items;
}

export function displayOf(def: ResourceDef | undefined, row: Row): string {
  const value = def?.display ? row[def.display] : undefined;
  return value === undefined || value === null || value === "" ? row.id : String(value);
}

// Looks up the display value of referenced rows. Returns the id when a row is unknown.
export function useRefNames(refPaths: string[]): (refPath: string, id: string) => string {
  const unique = [...new Set(refPaths)].filter((path) => findResource(path)?.display);
  const results = useQueries({
    queries: unique.map((path) => ({
      queryKey: ["rows", path, "all"],
      queryFn: () => fetchRows(path),
    })),
  });
  const names = new Map<string, string>();
  unique.forEach((path, index) => {
    const def = findResource(path);
    for (const row of results[index]?.data ?? []) {
      names.set(`${path}\u0000${row.id}`, displayOf(def, row));
    }
  });
  return (refPath, id) => names.get(`${refPath}\u0000${id}`) ?? id;
}

export function formatValue(
  field: FieldDef,
  value: unknown,
  refName?: (refPath: string, id: string) => string,
): string {
  if (value === null || value === undefined || value === "") return "";
  if (field.kind === "boolean") return value ? "Yes" : "No";
  if (field.kind === "ref" && field.ref && refName) return refName(field.ref, String(value));
  return String(value);
}

export function refPathsOf(fields: FieldDef[]): string[] {
  return fields.flatMap((field) => (field.ref ? [field.ref] : []));
}
