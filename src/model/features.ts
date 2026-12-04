// The features a spec uses, derived from its model in one place. Each backend target declares the ones it renders
// (src/backend/target.ts BackendTarget.supports), and a spec using one its target does not render is refused before
// anything is rendered (capabilityErrors).
import type { ApiModel } from "./api-model";

export type SpecFeature =
  | "auth"
  | "workspaces"
  | "audit"
  | "hooks"
  | "actions"
  | "stateMachine"
  | "readOnly"
  | "computed"
  | "aggregates"
  | "owner"
  | "permissions"
  | "jobs"
  | "webhooks"
  | "whileParent"
  | "files"
  | "csv"
  | "ui"
  | "uniqueRules"
  | "noOverlap"
  | "number"
  | "archive"
  | "capacity"
  | "monotonic"
  | "userFields";

export const SPEC_FEATURES: readonly SpecFeature[] = [
  "auth",
  "workspaces",
  "audit",
  "hooks",
  "actions",
  "stateMachine",
  "readOnly",
  "computed",
  "aggregates",
  "owner",
  "permissions",
  "jobs",
  "webhooks",
  "whileParent",
  "files",
  "csv",
  "ui",
  "uniqueRules",
  "noOverlap",
  "number",
  "archive",
  "capacity",
  "monotonic",
  "userFields",
];

/** The business rules among them: the names src/http/business.ts businessFeatures(spec) gives. */
export const BUSINESS_FEATURES: readonly SpecFeature[] = [
  "auth",
  "workspaces",
  "audit",
  "stateMachine",
  "readOnly",
  "computed",
  "aggregates",
  "owner",
  "permissions",
  "jobs",
  "webhooks",
  "whileParent",
  "uniqueRules",
  "noOverlap",
  "number",
  "archive",
  "capacity",
  "monotonic",
  "userFields",
];

/**
 * The features the model uses, sorted, no duplicates. For the business rules it agrees with businessFeatures(spec) on
 * a valid spec (a key that is present counts, empty jobs and webhooks do not); hooks and actions count when their list
 * is not empty; `ui` when options.ui says the build has a UI.
 */
export function specFeatures(model: ApiModel, options: { ui?: boolean } = {}): SpecFeature[] {
  const used = new Set<SpecFeature>();
  if (model.auth !== undefined) used.add("auth");
  if (model.auth?.workspaces === true) used.add("workspaces");
  if (model.audit !== undefined) used.add("audit");
  if (model.jobs.length > 0) used.add("jobs");
  if (model.webhooks.length > 0) used.add("webhooks");
  for (const r of model.resources) {
    if (r.stateMachine !== undefined) used.add("stateMachine");
    if (r.computed !== undefined) used.add("computed");
    if (r.aggregates !== undefined) used.add("aggregates");
    if (r.owner !== undefined) used.add("owner");
    if (r.permissions !== undefined) used.add("permissions");
    if (r.fields.some((f) => f.readOnly !== undefined)) used.add("readOnly");
    if (r.refs.some((ref) => ref.whileParent !== undefined)) used.add("whileParent");
    if ((r.hooks?.length ?? 0) > 0) used.add("hooks");
    if ((r.actions?.length ?? 0) > 0) used.add("actions");
    if (r.fields.some((f) => f.type === "file" || f.type === "image")) used.add("files");
    if (r.csv !== undefined) used.add("csv");
    if ((r.unique?.length ?? 0) > 0 || r.fields.some((f) => f.ignoreCase === true && f.unique === true)) used.add("uniqueRules");
    if (r.noOverlap !== undefined) used.add("noOverlap");
    if (r.number !== undefined) used.add("number");
    if (r.archive === true) used.add("archive");
    if ((r.capacity?.length ?? 0) > 0) used.add("capacity");
    if ((r.monotonic?.length ?? 0) > 0) used.add("monotonic");
    if (r.fields.some((f) => f.user === true)) used.add("userFields");
  }
  if (options.ui === true) used.add("ui");
  return [...used].sort();
}
