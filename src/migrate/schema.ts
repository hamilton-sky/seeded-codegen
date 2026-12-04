// The spec keys safe migrations add, as JSON Schema pieces for src/http/house-schema.ts to merge in (house stack only;
// API_SPEC_JSON_SCHEMA stays frozen). Rendering them (a deprecated field leaving the API and the UI) is a follow-up
// listed in docs/migrations.md; the planner and the migration writer already read them.
export const MIGRATION_JSON_SCHEMA = {
  field: {
    /** The field's name before this change: the column is renamed, its values kept. Consumed once; remove it after the migration ran. */
    renamedFrom: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
    /** Expand step of expand/contract: the column stays (nullable), hidden from the API and the UI. Drop the field in a later change. */
    deprecated: { type: "boolean" },
    /** A new column filled from an existing one when it is added (`UPDATE ... SET new = CAST(old AS type)`). Consumed once. */
    backfillFrom: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
  },
  resource: {
    /** The resource's name before this change: its table is renamed, its rows kept. */
    renamedFrom: { type: "string", pattern: "^[A-Z][A-Za-z0-9]*$" },
  },
} as const;
