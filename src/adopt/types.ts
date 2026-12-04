// Adopt: derive a house spec from an app that already exists (a database or an OpenAPI document).
// Both sources end in a Draft (spec-shaped, plus the keys the generator does not render yet); emit.ts turns a Draft into
// the spec, the same spec with the held-back keys, and the adoption report.
import type { ApiSpec, Field, Ref, Resource } from "../http/spec";

/**
 * How a report line is to be read.
 * - refused: the table, view or route was left out entirely.
 * - unmapped: a column, constraint or route detail was left out; the database or API still has it.
 * - guess: it was mapped, but from a name or a default, so a person should confirm it.
 * - pending: it is mapped, but the spec key does not exist yet in the generator (see docs/adopt.md); it is held back
 *   from spec.json and listed in spec.extended.json.
 * - info: nothing is lost; recorded so nothing is silent.
 * - mapped: the source's table, column or route became this part of the spec, as is.
 */
export type ReportLevel = "mapped" | "refused" | "unmapped" | "guess" | "pending" | "info";
export type ReportEntry = { level: ReportLevel; /** A table, column, path or operation, as the source names it. */ where: string; message: string };

/** The spec keys the house schema does not have yet. They are kept in the extended spec and stripped from spec.json. */
export type ExtendedField = {
  /** The column name when snake_case(field name) is not it. */
  column?: string;
  exclusiveMin?: number;
  exclusiveMax?: number;
  minLength?: number;
  maxLength?: number;
};
export type ExtendedResource = {
  /** The table name when the resource path does not give it. */
  table?: string;
  /** The primary key when it is not a text column called id. */
  id?: { type: "uuid" | "text" | "integer"; column?: string };
};
export type DraftRef = Ref & { column?: string };
export type DraftField = Omit<Field, "format"> & ExtendedField & { format?: Field["format"] | "date-time" | "uuid" };
export type DraftResource = Omit<Resource, "fields" | "refs"> & ExtendedResource & { fields: DraftField[]; refs: DraftRef[] };
export type Draft = { resources: DraftResource[]; auth?: ApiSpec["auth"]; report: ReportEntry[] };

/** What adopt hands back; the CLI writes spec.json, spec.extended.json and adopt-report.md from it. */
export type AdoptResult = {
  /** Valid for today's generator (validateHouseSpec). */
  spec: ApiSpec;
  /** The spec plus the keys held back until the generator renders them. Equal to `spec` when nothing was held back. */
  extended: unknown;
  report: ReportEntry[];
  /** adopt-report.md. */
  reportMd: string;
  /** Messages of validateHouseSpec on `spec`; empty when it is valid. A non-empty list is a refusal (exit 2). */
  errors: string[];
};

// ---------- the database side: one normalized schema, whichever database it was read from ----------

export type NormType = "string" | "number" | "integer" | "boolean" | "date" | "datetime" | "uuid" | "other";

export type NormColumn = {
  name: string;
  type: NormType;
  /** The database's own type name, for the report. */
  dbType: string;
  nullable: boolean;
  /** A literal default, parsed. */
  default?: string | number | boolean;
  /** The column has a default that is not a literal (now(), nextval(...), gen_random_uuid()). */
  serverDefault?: string;
  maxLength?: number;
  minLength?: number;
  scale?: number;
  min?: number;
  max?: number;
  exclusiveMin?: number;
  exclusiveMax?: number;
  values?: string[];
  /** A generated column's expression, as the database prints it. */
  generated?: string;
  /** An autoincrement or serial column. */
  autoIncrement?: boolean;
  /** Things the type mapping noticed (a guess, a lossy type); emit adds the table and column to each. */
  notes?: { level: ReportLevel; message: string }[];
};

export type NormFk = { columns: string[]; refTable: string; refColumns: string[]; onDelete: "cascade" | "restrict" | "other"; onDeleteRaw: string };

export type NormTable = {
  name: string;
  columns: NormColumn[];
  primaryKey: string[];
  foreignKeys: NormFk[];
  /** Unique constraints and unique indexes, each a list of columns. Partial indexes are in `notes`, not here. */
  uniques: string[][];
  /** Table-level facts the introspection could not map: CHECK text, partial indexes, plain indexes. */
  notes: ReportEntry[];
};

export type NormSchema = { source: string; tables: NormTable[]; notes: ReportEntry[] };
