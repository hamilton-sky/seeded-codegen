// v2 spec: an HTTP CRUD API. As in v1, the AI model only fills in this object; it never writes code.

export type FieldType = "string" | "number" | "integer" | "boolean";
export type Operation = "create" | "list" | "get" | "replace" | "update" | "delete";

export type Field = {
  name: string;
  type: FieldType;
  /** May be left out on create and replace. */
  optional?: boolean;
  /** Used when the field is left out on create. A field with a default is not required on create. */
  default?: string | number | boolean;
  /** No two rows may share this value: 409 on conflict. */
  unique?: boolean;
  /** Numbers only: inclusive bounds. */
  min?: number;
  max?: number;
  /** Strings only. */
  format?: "email";
  /** Set on create, never changed after: 400 if sent to replace or update. */
  immutable?: boolean;
};

export type Ref = {
  /** The parent resource's name. */
  resource: string;
  /** The field on this resource holding the parent's id, e.g. "authorId". Always a required string. */
  field: string;
  /** restrict: deleting a parent that still has children is 409. cascade: children are deleted too. */
  onDelete: "restrict" | "cascade";
  /** Adds GET /<parent path>/:id/<this path> listing this resource's rows for that parent. */
  nestedList?: boolean;
};

/** POST /<path>/:id/<action> with {"<input>": integer} adds input to an integer field. */
export type Counter = { action: string; field: string; input: string; floor?: number; ceiling?: number };

export type Resource = {
  name: string;
  path: string;
  fields: Field[];
  refs: Ref[];
  operations: Operation[];
  /** Fields usable as exact-match query parameters on list. */
  filters: string[];
  sort?: { field: string; caseInsensitive?: boolean };
  /** When set, list takes limit/offset and returns {items, total}; otherwise list returns an array. */
  paginate?: { defaultLimit: number; maxLimit: number };
  counters: Counter[];
};

export type ApiSpec = { resources: Resource[] };

